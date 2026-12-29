/**
 * Shape animation (<p:timing>) read/write — the engine layer behind PowerPoint's
 * "Animations" tab.
 *
 * Model: a slide's animations are an ordered list SlideAnimation[], each item =
 * target shape (spid) + effect + trigger (onClick/withPrev/afterPrev) +
 * duration/delay. On write-back the whole <p:timing> is rebuilt (tmRoot → mainSeq
 * → one par per "click group" → one par per effect), structurally identical to
 * the skeleton PowerPoint itself generates, so the saved pptx plays directly in
 * PowerPoint.
 *
 * spid targeting: OOXML animations use <p:spTgt spid="N"/> pointing at the shape's
 * <p:cNvPr id="N">. The editor's element ids are transient (they change on
 * reparse), so elementSpid() extracts the stable cNvPr id from the element's raw
 * bytes for the mapping.
 *
 * Read-back: what this file writes round-trips losslessly, PowerPoint's presets in
 * anim-presets.ts read back as themselves, and any other effect keeps its bytes
 * (presetXml) under the name of the nearest effect of its class.
 */
import { parRepeat } from './anim-behaviors'
import {
  ANIM_PRESET_KINDS,
  DEFAULT_MOTION_PATH,
  DIRECTION_SUB,
  animClassOf,
  animDefOf,
  animDirectionFits,
  animPresetOf,
  animVariantsById,
  expandPresetBody,
  presetStepMs,
} from './anim-presets'
import type { AnimPresetDef, AnimPresetKind } from './anim-presets'
import {
  MOTION_PATH_EASE,
  modelMotionPath,
  motionPathTokenRe,
  motionPathPresetFor,
  motionPathPresetOf,
  shiftMotionPath,
} from './anim-paths'
import type { MotionPathPreset } from './anim-paths'
import { outOfGroup } from './connection-sites'
import { countTextUnits } from './text-units'
import type { GroupElement, Slide, SlideElement, TextRun } from './types'

/** The effects older than the galleries in anim-presets, which hold what these write too */
const EVERYDAY = [
  'appear',
  'fade',
  'flyIn',
  'wipe',
  'wipeDown',
  'splitIn',
  'flipIn',
  'zoom',
  'spin',
  'grow',
  'disappear',
  'fadeOut',
  'flyOut',
  'wipeOut',
  'shrink',
  'zoomOut',
] as const

/** What is no preset: a move along a path, and what a video or a sound is told (PowerPoint's Media group) */
const OTHER = {
  motionPath: { id: 0, cls: 'path', sub: 0 },
  mediaPlay: { id: 1, cls: 'mediacall', sub: 0 },
  mediaPause: { id: 2, cls: 'mediacall', sub: 0 },
  mediaStop: { id: 3, cls: 'mediacall', sub: 0 },
} as const

type OtherKind = keyof typeof OTHER

export type AnimEffectKind = (typeof EVERYDAY)[number] | OtherKind | AnimPresetKind

export type AnimTrigger = 'onClick' | 'withPrev' | 'afterPrev'
/** Side a fly/wipe effect comes from (entrance) or leaves towards (exit). */
export type AnimSide = 'top' | 'bottom' | 'left' | 'right'
/** The corners are Fly In / Fly Out only. */
export type AnimDirection = AnimSide | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'
export const ANIM_DIRECTIONS: readonly AnimDirection[] = [
  'top',
  'bottom',
  'left',
  'right',
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
]
export { animClassOf, animDirectionFits }

export const ANIM_TRIGGERS: readonly AnimTrigger[] = ['onClick', 'withPrev', 'afterPrev']
export type { AnimClass } from './anim-presets'

export interface SlideAnimation {
  /** Target shape's cNvPr id (<p:spTgt spid>) */
  spid: number
  effect: AnimEffectKind
  trigger: AnimTrigger
  /** One pass, without what repeats and text builds add */
  durationMs: number
  /** From where the block of effects it plays in starts (see placeAnims) */
  delayMs: number
  /**
   * Motion path (valid when effect='motionPath'): SVG subset M/L/C/Z,
   * coordinates 0..1 relative to slide width/height (same as OOXML animMotion's
   * relative path).
   */
  motionPath?: string
  /** One of PowerPoint's 64 preset paths (its presetID), while motionPath is still that preset's path */
  pathPreset?: number
  /** Effect Options > Origin > Locked: the path stays where it is on the slide when its object moves */
  pathLocked?: boolean
  /** Per-paragraph animation: 0-based paragraph number (written as pRg st/end); unset = whole shape */
  paragraph?: number
  /** The fill and the line of the shape alone: what PowerPoint brings in ahead of the paragraphs of a text it builds */
  background?: true
  /** flyIn/flyOut/wipe/wipeOut only; unset = the effect's PowerPoint default side (bottom) */
  direction?: AnimDirection
  /** Effect Options off their default, as anim-presets names them ('vertical', 'out+box'); unset = all default */
  variant?: string
  /**
   * Verbatim effect <p:par> for presets the model has no writer for: read-back keeps
   * the original bytes here (effect holds the closest modeled approximation) and the
   * writer emits them unchanged, so editing another animation never downgrades this one.
   */
  presetXml?: string
  /** presetID/presetClass/presetSubtype of a kept-verbatim effect (read-back, with presetXml) */
  preset?: { id: number; cls: string; sub: number }
  /**
   * Media effects only: the target's media kind, so the writer can add the
   * <p:video>/<p:audio> media node PowerPoint expects next to the main sequence.
   */
  mediaKind?: 'video' | 'audio'
  /**
   * Trigger > On Click of: the effect plays when this shape is clicked instead
   * of in the slide's own order (it lives in that shape's interactive sequence).
   */
  triggerSpid?: number
}

/** Whether the effect is a media command (play/pause/stop on a video or audio shape). */
export function isMediaEffect(effect: AnimEffectKind): boolean {
  return effect === 'mediaPlay' || effect === 'mediaPause' || effect === 'mediaStop'
}

/** Extract the element's own <p:cNvPr id> from its raw bytes (the first one is the element itself; group children follow). */
export function elementSpid(el: SlideElement): number | null {
  const m = /<p:cNvPr\s[^>]*\bid=["'](\d+)["']/.exec(el.anchor.originalXml)
  return m ? Number(m[1]) : null
}

/** An object an effect can name: a top-level element, or a member of a group at any depth. */
export interface AnimTarget {
  el: SlideElement
  /** the groups it sits in, outermost first; empty for a top-level element */
  groups: GroupElement[]
}

/**
 * Every object of the slide by its `<p:cNvPr id>`, through its groups. Where a file
 * repeats an id, a top-level element keeps it before a member, the first before the next.
 */
export function animTargets(slide: Slide): Map<number, AnimTarget> {
  const index = new Map<number, AnimTarget>()
  const keep = (spid: number | null, target: AnimTarget): void => {
    if (spid != null && Number.isFinite(spid) && !index.has(spid)) index.set(spid, target)
  }
  for (const el of slide.elements) keep(elementSpid(el), { el, groups: [] })
  const walk = (grp: GroupElement, above: GroupElement[]): void => {
    const groups = [...above, grp]
    for (const el of grp.children) {
      // a member's bytes live in its group's: its own id is what the parse kept
      keep(Number(el.nvId ?? NaN), { el, groups })
      if (el.type === 'group') walk(el, groups)
    }
  }
  for (const el of slide.elements) if (el.type === 'group') walk(el, [])
  return index
}

/** The middle of an object on the slide (EMU), through the turn, flip and scale of its groups. */
export function animTargetCentre(target: AnimTarget): { x: number; y: number } {
  const o = target.el.transform.offset
  return target.groups.reduceRight((p, grp) => outOfGroup(grp, p), {
    x: o.x + o.cx / 2,
    y: o.y + o.cy / 2,
  })
}

// ── Write: SlideAnimation[] → <p:timing> ───────────────────────────────

const MEDIA_CMD: Record<'mediaPlay' | 'mediaPause' | 'mediaStop', string> = {
  mediaPlay: 'playFrom(0.0)',
  mediaPause: 'togglePause',
  mediaStop: 'stop',
}

/** Media effect from a <p:cmd cmd="…"> string; null for non-media commands. */
function mediaEffectFromCmd(cmd: string): AnimEffectKind | null {
  if (cmd.startsWith('playFrom')) return 'mediaPlay'
  if (cmd === 'togglePause') return 'mediaPause'
  if (cmd === 'stop') return 'mediaStop'
  return null
}

/** presetClass:presetID(:presetSubtype) → effect (read-back mapping; unmodeled ones map to a same-class approximation). */
export const ANIM_EFFECTS: readonly AnimEffectKind[] = [
  ...EVERYDAY,
  ...(Object.keys(OTHER) as OtherKind[]),
  ...ANIM_PRESET_KINDS,
]

/** presetID, presetClass and presetSubtype: what PowerPoint's animation pane names an effect by. */
const presetIdsOf = (effect: AnimEffectKind): { id: number; cls: string; sub: number } =>
  animPresetOf(effect) ?? OTHER[effect as OtherKind]

/** The build group a kept effect's node names, as its file numbered it; null when it names none. */
function keptGrp(a: SlideAnimation): number | null {
  const m = a.presetXml && /^<p:par>\s*<p:cTn\b[^>]*?\sgrpId="(\d+)"/.exec(a.presetXml)
  return m ? Number(m[1]) : null
}

/**
 * What the build list says of an effect's target, as PowerPoint writes it: a shape that
 * draws a fill or a line animates its background, a chart builds as one graphic, and a
 * connector, a picture, a group or a table has no entry and no group.
 * Known where the slide is at hand (setSlideAnimations); an effect written without is plain.
 */
type TargetKind = 'drawn' | 'bare' | 'unbuilt' | 'chart'
const TARGET_KIND = new WeakMap<SlideAnimation, TargetKind>()

function targetKindOf(el: SlideElement | undefined): TargetKind {
  if (!el) return 'bare'
  const frame = el.type === 'passthrough' ? el.kind : el.type
  if (frame === 'picture' || frame === 'group' || frame === 'table') return 'unbuilt'
  if (frame === 'chart') return 'chart'
  if (el.type !== 'text' && el.type !== 'shape') return 'bare'
  if (el.id.startsWith('cxn_') || /^\s*<p:cxnSp[\s/>]/.test(el.anchor.originalXml)) return 'unbuilt'
  const drawn =
    (!!el.fill && el.fill.type !== 'none') ||
    !!el.useBgFill ||
    (!!el.stroke && el.stroke.fill.type !== 'none')
  return drawn ? 'drawn' : 'bare'
}

/** The paragraphs of an effect's target, known where TARGET_KIND is: a text build lasts as long as they are. */
const TARGET_TEXT = new WeakMap<SlideAnimation, TextRun[][]>()

const textOf = (el: SlideElement | undefined): TextRun[][] =>
  el && 'text' in el && el.text ? el.text.paragraphs.map((p) => p.runs) : []

/** Where an effect's target lies in the stack of its slide, known where TARGET_KIND is. */
const TARGET_PLACE = new WeakMap<SlideAnimation, number>()

/** Looks the targets of the effects up on their slide. */
function knowTargets(slide: Slide, anims: SlideAnimation[]): void {
  const targets = animTargets(slide)
  const places = new Map([...targets.keys()].map((spid, i) => [spid, i]))
  for (const a of anims) {
    const el = targets.get(a.spid)?.el
    TARGET_KIND.set(a, targetKindOf(el))
    TARGET_TEXT.set(a, textOf(el))
    const place = places.get(a.spid)
    if (place != null) TARGET_PLACE.set(a, place)
  }
}

/**
 * A build list in PowerPoint's order: as its objects are stacked on the slide, not as they play,
 * and the builds of one object by number. An entry of an object not known stays behind the one
 * it came after.
 */
function inStack(entries: string, anims: SlideAnimation[]): string {
  const places = new Map<number, number>()
  for (const a of anims) {
    const place = TARGET_PLACE.get(a)
    if (place != null) places.set(a.spid, place)
  }
  if (!places.size) return entries
  const number = (xml: string, name: string) =>
    Number(new RegExp(`\\b${name}="(\\d+)"`).exec(xml)?.[1] ?? 0)
  let place = -1
  return [
    ...entries.matchAll(
      /<p:bld\w+\b[^>]*\/>|<p:(bld(?:P|Dgm|OleChart|Graphic))\b[^>]*>[\s\S]*?<\/p:\1>/g,
    ),
  ]
    .map(([xml], i) => {
      const spid = number(xml, 'spid')
      place = places.get(spid) ?? place
      return { xml, i, place, spid, grpId: number(xml, 'grpId') }
    })
    .sort((x, y) => x.place - y.place || (x.spid === y.spid ? x.grpId - y.grpId : 0) || x.i - y.i)
    .map((e) => e.xml)
    .join('')
}

/** What of its shape an effect plays on: one paragraph of the text, the background, or (neither) all of it */
type Target = Pick<SlideAnimation, 'spid' | 'paragraph' | 'background'>
const sameTarget = (x: Target, y: Target): boolean =>
  x.spid === y.spid &&
  (x.paragraph ?? null) === (y.paragraph ?? null) &&
  !x.background === !y.background

/** One of the effects that bring a text in by paragraph */
const inTextBuild = (a: Target): boolean => a.paragraph != null || !!a.background

const unbuilt = (a: SlideAnimation): boolean => TARGET_KIND.get(a) === 'unbuilt'
const buildEntryXml = (a: SlideAnimation, grpId: number): string =>
  TARGET_KIND.get(a) === 'chart'
    ? `<p:bldGraphic spid="${a.spid}" grpId="${grpId}"><p:bldAsOne/></p:bldGraphic>`
    : `<p:bldP spid="${a.spid}" grpId="${grpId}"${animBgOf(a)}/>`
/** Emphasis on the text alone (its font, colour, size, style, weight), by presetID: it leaves the background out */
const TEXT_ONLY_EMPH = new Set([2, 3, 4, 5, 10, 15, 18, 28, 31])
function animBgOf(a: SlideAnimation): string {
  const { id, cls } = a.preset ?? presetIdsOf(a.effect)
  if (cls === 'emph' && TEXT_ONLY_EMPH.has(id)) return ''
  return TARGET_KIND.get(a) === 'drawn' ? ' animBg="1"' : ''
}
/** The build group on an effect's node. */
const grpAttr = (p: Placed): string => (unbuilt(p.a) ? '' : ` grpId="${p.grpId}"`)

/**
 * Whether an effect takes a build group. A kept effect says so itself; of the ones
 * written here, media commands and the presets PowerPoint writes without one do not.
 */
const hasBuild = (a: SlideAnimation): boolean =>
  a.presetXml
    ? keptGrp(a) != null
    : !isMediaEffect(a.effect) && animPresetOf(a.effect, a.variant)?.iter !== '' && !unbuilt(a)

/**
 * Build group numbers of a slide, handed out in list order per shape. The effects of one text
 * build share a number, as PowerPoint gives them: the background and every paragraph of a shape
 * coming in, or going out. So do kept effects that shared one in their file (the series of a chart).
 */
class BuildGroups {
  private next = new Map<number, number>()
  private kept = new Map<string, number>()
  /** The last text build of each shape and class: its number, and the parts it has an effect for */
  private texts = new Map<string, { grpId: number; parts: Set<number> }>()
  take(a: SlideAnimation): number {
    const cur = this.next.get(a.spid) ?? 0
    if (!hasBuild(a)) return cur
    const own = keptGrp(a)
    if (inTextBuild(a)) {
      const key = `${a.spid}:${animClassOf(a.effect)}`
      const part = a.paragraph ?? -1
      const text = this.texts.get(key)
      if (text && !text.parts.has(part)) {
        text.parts.add(part)
        return text.grpId
      }
      this.texts.set(key, { grpId: cur, parts: new Set([part]) })
    } else if (own != null) {
      const key = `${a.spid}:${own}`
      const had = this.kept.get(key)
      if (had != null) return had
      this.kept.set(key, cur)
    }
    this.next.set(a.spid, cur + 1)
    return cur
  }
}

/** The build group each effect was read with (null: none on its node). */
const READ_GRP = new WeakMap<SlideAnimation, number | null>()

/** The <p:bldP> entries of a timing as written, with the effects that referred to them. */
interface OrigBuilds {
  entries: Map<string, string>
  effects: Array<{ a: SlideAnimation; grp: number }>
}

function origBuildsOf(bodySuffix: string): OrigBuilds {
  const entries = new Map<string, string>()
  const bld = /<p:bldLst\b[^>]*>([\s\S]*?)<\/p:bldLst>/.exec(bodySuffix)?.[1] ?? ''
  for (const m of bld.matchAll(/<p:bldP\b[^>]*\/>|<p:bldP\b[^>]*>[\s\S]*?<\/p:bldP>/g)) {
    const spid = /\bspid="(\d+)"/.exec(m[0])?.[1]
    const grp = /\bgrpId="(\d+)"/.exec(m[0])?.[1]
    if (spid && grp && !entries.has(`${spid}:${grp}`)) entries.set(`${spid}:${grp}`, m[0])
  }
  const effects = readSlideTimingXml(bodySuffix).flatMap((a) => {
    const grp = READ_GRP.get(a)
    return grp == null ? [] : [{ a, grp }]
  })
  return { entries, effects }
}

const sameEffect = (x: SlideAnimation, y: SlideAnimation): boolean =>
  sameTarget(x, y) &&
  x.effect === y.effect &&
  (x.direction ?? null) === (y.direction ?? null) &&
  (x.variant ?? null) === (y.variant ?? null) &&
  (x.motionPath ?? null) === (y.motionPath ?? null) &&
  (x.pathPreset ?? null) === (y.pathPreset ?? null) &&
  !x.pathLocked === !y.pathLocked &&
  (x.presetXml ?? null) === (y.presetXml ?? null)

/** The length a new effect of this kind gets: PowerPoint's own. */
export const animDefaultDuration = (effect: AnimEffectKind): number =>
  animPresetOf(effect)?.dur ?? (effect === 'motionPath' ? 2000 : 0)

const directionFromPreset = (effect: AnimEffectKind, sub: number): AnimDirection | undefined =>
  ANIM_DIRECTIONS.find((d) => DIRECTION_SUB[d] === sub && animDirectionFits(effect, d))

function modeledEffect(cls: string, id: number): AnimEffectKind | null {
  if (cls === 'path') return 'motionPath'
  if (cls === 'mediacall') return id === 2 ? 'mediaPause' : id === 3 ? 'mediaStop' : 'mediaPlay'
  const exact: Record<string, AnimEffectKind> = {
    'entr:1': 'appear',
    'entr:10': 'fade',
    'entr:2': 'flyIn',
    'entr:22': 'wipe',
    'entr:16': 'splitIn',
    'entr:30': 'flipIn',
    'entr:23': 'zoom',
    'emph:8': 'spin',
    'emph:6': 'grow',
    'exit:1': 'disappear',
    'exit:10': 'fadeOut',
    'exit:2': 'flyOut',
    'exit:22': 'wipeOut',
    'exit:30': 'shrink',
    'exit:23': 'zoomOut',
  }
  return exact[`${cls}:${id}`] ?? null
}

function effectFromPreset(cls: string, id: number): AnimEffectKind {
  const hit = modeledEffect(cls, id)
  if (hit) return hit
  if (cls === 'exit') return 'fadeOut'
  if (cls === 'emph') return 'pulse'
  return 'fade'
}

const NODE_TYPE: Record<AnimTrigger, string> = {
  onClick: 'clickEffect',
  withPrev: 'withEffect',
  afterPrev: 'afterEffect',
}

interface IdGen {
  next: () => number
}

/**
 * Behavior target <p:tgtEl>. With paragraph, adds txEl/pRg: ECMA-376
 * CT_IndexRange's st/end are 0-based paragraph indices (files generated by
 * PowerPoint use st="0" for the first paragraph), mapping directly.
 */
function tgtElXml(a: SlideAnimation): string {
  const part = a.background
    ? '<p:bg/>'
    : a.paragraph != null
      ? `<p:txEl><p:pRg st="${a.paragraph}" end="${a.paragraph}"/></p:txEl>`
      : ''
  return part
    ? `<p:tgtEl><p:spTgt spid="${a.spid}">${part}</p:spTgt></p:tgtEl>`
    : `<p:tgtEl><p:spTgt spid="${a.spid}"/></p:tgtEl>`
}

export { DEFAULT_MOTION_PATH }

/** One `A` for every point of a path: what PowerPoint writes for a path drawn by hand. */
function pathPointTypes(path: string): string {
  const tokens = path.match(motionPathTokenRe()) ?? []
  let cmd = ''
  let numbers = 0
  let points = 0
  const close = (): void => {
    points += Math.floor(numbers / (cmd === 'C' ? 6 : 2))
    numbers = 0
  }
  for (const t of tokens) {
    if (/^[A-Za-z]$/.test(t)) {
      close()
      cmd = t.toUpperCase()
    } else if (cmd === 'M' || cmd === 'L' || cmd === 'C') numbers++
  }
  close()
  return 'A'.repeat(points)
}

/**
 * Move along a path (<p:animMotion>). A path of its own is written as PowerPoint writes
 * one drawn by hand: a space after the last point, no end marker, a type for every point.
 */
function motionAnimXml(
  gen: IdGen,
  tgt: string,
  dur: number,
  path: string,
  preset?: MotionPathPreset,
  locked?: boolean,
): string {
  const p = modelMotionPath(path) || DEFAULT_MOTION_PATH
  const pathAttr = preset ? preset.path : `${p} `
  return (
    `<p:animMotion origin="layout" path="${pathAttr}" pathEditMode="${locked ? 'fixed' : 'relative'}" ptsTypes="${preset ? '' : pathPointTypes(p)}">` +
    `<p:cBhvr><p:cTn id="${gen.next()}" dur="${dur}" fill="hold"/>` +
    tgt +
    '<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst>' +
    '</p:cBhvr></p:animMotion>'
  )
}

/** Behavior list of one effect (a combination of set/animEffect/anim/animScale/animRot). */
function effectBehaviorsXml(gen: IdGen, a: SlideAnimation): string {
  const dur = Math.max(1, Math.round(a.durationMs))
  const target = tgtElXml(a)
  const def = animDefOf(a)
  if (def)
    return scalePresetTimes(expandPresetBody(def.body, target), def.dur, dur).replace(
      /<p:cTn /g,
      () => `<p:cTn id="${gen.next()}" `,
    )
  if (a.effect === 'motionPath')
    return motionAnimXml(
      gen,
      target,
      dur,
      a.motionPath ?? DEFAULT_MOTION_PATH,
      motionPathPresetFor(a),
      a.pathLocked,
    )
  // a Play lasts as long as what it plays, where that is known: the effect after it waits for it
  return (
    `<p:cmd type="call" cmd="${MEDIA_CMD[a.effect as keyof typeof MEDIA_CMD]}"><p:cBhvr>` +
    `<p:cTn id="${gen.next()}" dur="${a.effect === 'mediaPlay' ? dur : 1}" fill="hold"/>${target}</p:cBhvr></p:cmd>`
  )
}

const BEHAVIOR_TIME_RE =
  /<p:cTn( id="\d+")? dur="(\d+)"([^>]*?)(\/?)>(?:<p:stCondLst><p:cond delay="(\d+)"\/><\/p:stCondLst>)?/g

/**
 * A preset body stretched from its own length to `to` ms: every behaviour keeps its
 * share of the effect, and the set that hides an exit stays on the last millisecond.
 */
function scalePresetTimes(body: string, from: number, to: number): string {
  if (from <= 0 || to === from) return body
  const at = (ms: number) => Math.round((ms * to) / from)
  return body.replace(BEHAVIOR_TIME_RE, (_m, id, durStr, rest, selfClose, delayStr) => {
    const delay = Number(delayStr ?? 0)
    const dur = Number(durStr)
    const start = dur === 1 && delay > 0 ? Math.max(0, at(delay + 1) - 1) : at(delay)
    const length = dur === 1 ? 1 : Math.max(1, at(dur))
    const cond =
      delayStr === undefined ? '' : `<p:stCondLst><p:cond delay="${start}"/></p:stCondLst>`
    return `<p:cTn${id ?? ''} dur="${length}"${rest}${selfClose}>${cond}`
  })
}

/** When the last behaviour of an effect body ends (ms from the effect's start). */
function behaviorsEndMs(body: string): number {
  let end = 0
  for (const m of body.matchAll(
    /<p:cTn\b[^>]*?\bdur="(\d+)"([^>]*?)\/?>(?:<p:stCondLst><p:cond delay="(\d+)"\/><\/p:stCondLst>)?/g,
  )) {
    const length = Number(m[1]) * (/\bautoRev="1"/.test(m[2]!) ? 2 : 1)
    end = Math.max(end, Number(m[3] ?? 0) + length)
  }
  return end
}

interface Placed {
  a: SlideAnimation
  grpId: number
}

/** Effects that play together, and when they do, from the start of their step */
interface Block {
  startMs: number
  items: Placed[]
}

/** What one click plays, block by block */
interface Step {
  /** Not waiting for a click: it starts with the slide, or with the click on a trigger's shape */
  auto: boolean
  blocks: Block[]
}

/** The text build on the node of a kept effect: its unit, and the wait between two of them */
const ITERATE =
  /^<p:par>\s*<p:cTn\b(?:(?!<p:childTnLst>)[\s\S])*<p:iterate\b[^>]*\btype="(lt|wd)"[^>]*>\s*<p:tm(Pct|Abs) val="(\d+)"/

/** Animate text > By letter / By word: how many come in, and how long after one the next does (ms). */
function textBuildOf(a: SlideAnimation, passMs: number): { units: number; stepMs: number } {
  const paragraphs = TARGET_TEXT.get(a)
  const kept = a.presetXml ? ITERATE.exec(a.presetXml) : null
  const def = a.presetXml ? undefined : animPresetOf(a.effect, a.variant)
  const stepMs = kept
    ? kept[2] === 'Abs'
      ? Number(kept[3])
      : (Number(kept[3]) / 100000) * passMs
    : def
      ? presetStepMs(def, passMs)
      : 0
  if (!stepMs || !paragraphs) return { units: 1, stepMs: 0 }
  const own = a.paragraph == null ? paragraphs : paragraphs.slice(a.paragraph, a.paragraph + 1)
  return { units: countTextUnits(own, kept?.[1] === 'wd' ? 'wd' : 'lt'), stepMs }
}

/** What an effect takes to play once (ms): one that only shows or hides a millisecond, one that sets a state for good none. */
function passMsOf(a: SlideAnimation): number {
  if (a.durationMs > 0) return Math.round(a.durationMs)
  if (a.presetXml) return behaviorsEndMs(behaviorsOf(a.presetXml))
  return animPresetOf(a.effect, a.variant) ? 0 : 1
}

/**
 * How long an effect plays for, as PowerPoint counts it for what comes after: its text build to the
 * last letter, back again when it is rewound, and over when it repeats.
 */
function spanMs(a: SlideAnimation): number {
  const passMs = passMsOf(a)
  const { units, stepMs } = textBuildOf(a, passMs)
  // no time of its own: a step for every letter, however often it repeats
  if (!passMs) return Math.round(units * stepMs)
  const back = /^<p:par>\s*<p:cTn\b[^>]*\bautoRev="1"/.test(a.presetXml ?? '')
  const once = (passMs + Math.max(0, units - 1) * stepMs) * (back ? 2 : 1)
  const ms = Math.round(once * passesOf(a.presetXml))
  return ms === 1 ? 0 : ms
}

const delayOf = (a: SlideAnimation): number => Math.max(0, Math.round(a.delayMs))

/**
 * When effects play, as PowerPoint has it (measured on files it wrote). A step is played in blocks
 * one after another. On Click opens a step, and After Previous a block, which starts when
 * everything in the block before has ended. With Previous plays in the block of the effect before
 * it. A delay counts from the start of the block, not from the effect before. A first effect that
 * is not On Click plays with the slide.
 * `builds` carries the build groups already handed out (continued on incremental append).
 */
function placeAnims(anims: SlideAnimation[], builds = new BuildGroups()): Step[] {
  const steps: Step[] = []
  let endMs = 0
  for (const a of anims) {
    if (a.trigger === 'onClick' || !steps.length) {
      steps.push({ auto: a.trigger !== 'onClick', blocks: [{ startMs: 0, items: [] }] })
      endMs = 0
    } else if (a.trigger === 'afterPrev') steps.at(-1)!.blocks.push({ startMs: endMs, items: [] })
    const block = steps.at(-1)!.blocks.at(-1)!
    block.items.push({ a, grpId: builds.take(a) })
    endMs = Math.max(endMs, block.startMs + delayOf(a) + spanMs(a))
  }
  return steps
}

/** When an effect starts, counted from the click (or the slide) that starts its step, and how long it plays */
export interface AnimTime {
  startMs: number
  spanMs: number
}

/** The times of the slide's effects, in the order of the list. */
export function animationTimes(slide: Slide, anims: SlideAnimation[]): AnimTime[] {
  knowTargets(slide, anims)
  const times = new Map<SlideAnimation, AnimTime>()
  const main = anims.filter((a) => a.triggerSpid == null)
  for (const list of [main, ...byTrigger(anims.filter((a) => a.triggerSpid != null)).values()])
    for (const { blocks } of placeAnims(list))
      for (const { startMs, items } of blocks)
        for (const { a } of items)
          times.set(a, { startMs: startMs + delayOf(a), spanMs: spanMs(a) })
  return anims.map((a) => times.get(a)!)
}

/** One effect's <p:par> (cTn with presetID/presetClass + start + behaviors). */
function effectParXml(gen: IdGen, p: Placed): string {
  if (p.a.presetXml) return placePresetXml(gen, p)
  const def = animDefOf(p.a)
  if (def) return presetParXml(gen, p, def)
  const preset = presetIdsOf(p.a.effect)
  const path = motionPathPresetFor(p.a)
  return (
    '<p:par>' +
    `<p:cTn id="${gen.next()}" presetID="${path?.id ?? preset.id}" presetClass="${preset.cls}" presetSubtype="${preset.sub}"${p.a.effect === 'motionPath' ? ` ${MOTION_PATH_EASE}` : ''} fill="hold"${grpAttr(p)} nodeType="${NODE_TYPE[p.a.trigger]}">` +
    `<p:stCondLst><p:cond delay="${delayOf(p.a)}"/></p:stCondLst>` +
    `<p:childTnLst>${effectBehaviorsXml(gen, p.a)}</p:childTnLst>` +
    '</p:cTn></p:par>'
  )
}

/** The effect node of a PowerPoint preset, attribute for attribute as PowerPoint writes it. */
function presetParXml(gen: IdGen, p: Placed, def: AnimPresetDef): string {
  const attrs = [
    `id="${gen.next()}"`,
    `presetID="${def.id}"`,
    `presetClass="${def.cls}"`,
    `presetSubtype="${def.sub}"`,
    def.head,
    def.iter && !unbuilt(p.a) ? `grpId="${p.grpId}"` : '',
    `nodeType="${NODE_TYPE[p.a.trigger]}"`,
  ]
  // PowerPoint for Mac writes one with no interval on many more; the one for Windows does not
  const iterate =
    (def.iter === 'pct' || def.iter === 'abs') && def.step > 0
      ? `<p:iterate type="lt"><p:tm${def.iter === 'pct' ? 'Pct' : 'Abs'} val="${def.step}"/></p:iterate>`
      : ''
  return (
    `<p:par><p:cTn ${attrs.filter(Boolean).join(' ')}>` +
    `<p:stCondLst><p:cond delay="${delayOf(p.a)}"/></p:stCondLst>${iterate}` +
    `<p:childTnLst>${effectBehaviorsXml(gen, p.a)}</p:childTnLst>` +
    '</p:cTn></p:par>'
  )
}

/** An effect <p:par> without what placement decides: ids, build group, trigger and start. */
function placementFree(par: string): string {
  return par
    .replace(/(<p:cTn) id="\d+"/g, '$1')
    .replace(/<p:cTn\b[^>]*>/, (open) => open.replace(/\s(?:grpId|nodeType)="[^"]*"/g, ''))
    .replace(/(<p:stCondLst><p:cond delay=")\d+(")/, '$10$2')
}

/** Whether an effect <p:par> is what this file's own writer gives for the effect read from it. */
function writtenHere(par: string, read: SlideAnimation): boolean {
  let n = 0
  const own = effectParXml({ next: () => ++n }, { a: read, grpId: 0 })
  return placementFree(own) === placementFree(par)
}

/**
 * The lengths a preset may have been given to come out as these behaviours. Every time in them is
 * rounded on its own, so that the last one ends a millisecond or two before or after the length.
 */
function presetLengths(def: AnimPresetDef, body: string): number[] {
  if (def.dur === 0) return [0]
  const end = behaviorsEndMs(body)
  return [end, end - 1, end + 1, end - 2, end + 2].filter((ms) => ms > 0)
}

const PRESET_KIND_BY_ID = new Map<string, AnimPresetKind>(
  ANIM_PRESET_KINDS.map((k) => {
    const def = animPresetOf(k)!
    return [`${def.cls}:${def.id}`, k]
  }),
)

/**
 * The preset kind an effect <p:par> is, when it is exactly what that kind writes for the
 * same target and length. A variant PowerPoint wrote differently (another subtype, a
 * picked colour, a repeat) is not: it keeps its bytes.
 */
function presetKindOfPar(
  par: string,
  kind: AnimEffectKind,
  target: Target,
  body: string,
  variant?: string,
): SlideAnimation | null {
  const def = animPresetOf(kind, variant)!
  const own = placementFree(par)
  for (const durationMs of presetLengths(def, body)) {
    const a: SlideAnimation = {
      ...target,
      effect: kind,
      trigger: 'onClick',
      durationMs,
      delayMs: 0,
      ...(variant ? { variant } : {}),
    }
    let n = 0
    const written = presetParXml({ next: () => ++n }, { a, grpId: 0 }, def)
    if (placementFree(written) === own) return a
  }
  return null
}

const behaviorsOf = (par: string): string => par.slice(par.indexOf('<p:childTnLst>'))

/**
 * The Effect Options an effect <p:par> was saved with: the variant whose behaviours it
 * has, whatever its node says of a text build; else the one its subtype alone names.
 */
function variantOfPar(
  par: string,
  cls: string,
  pid: number,
  psub: number,
  target: Target,
  body: string,
): { kind: AnimEffectKind; variant: string } | null {
  const all = animVariantsById(cls, pid).filter((v) => v.def.sub === psub)
  const own = behaviorsOf(placementFree(par))
  const same = all.find((v) =>
    presetLengths(v.def, body).some((durationMs) => {
      const a: SlideAnimation = {
        ...target,
        effect: v.kind as AnimEffectKind,
        variant: v.variant,
        trigger: 'onClick',
        durationMs,
        delayMs: 0,
      }
      let n = 0
      const written = presetParXml({ next: () => ++n }, { a, grpId: 0 }, v.def)
      return behaviorsOf(placementFree(written)) === own
    }),
  )
  // an id and subtype no default writes and one variant alone does
  const base = all.length === 1 ? animPresetOf(all[0]!.kind) : undefined
  const named = base && (base.id !== pid || base.sub !== psub) ? all[0] : undefined
  const hit = same ?? named
  return hit ? { kind: hit.kind as AnimEffectKind, variant: hit.variant } : null
}

/**
 * A verbatim effect <p:par> re-placed in the rebuilt sequence: cTn ids are renumbered
 * into the slide's id space and the outer cTn takes the list's trigger, group and
 * start; the behaviors inside keep their original bytes, stretched when the list gives
 * the effect another length.
 */
function placePresetXml(gen: IdGen, p: Placed): string {
  const moved = new Map<string, number>()
  const own = p.a.presetXml!
  const passMs = behaviorsEndMs(behaviorsOf(own))
  const to = Math.round(p.a.durationMs)
  const timed = to > 0 && passMs > 1 ? scalePresetTimes(own, passMs, to) : own
  let xml = timed.replace(/(<p:cTn\b[^>]*?\bid=")(\d+)(")/g, (_m, a, old, b) => {
    const id = gen.next()
    moved.set(old, id)
    return `${a}${id}${b}`
  })
  // a sound starts with the node it names: the name follows the node
  xml = xml.replace(/(<p:r?tn val=")(\d+)(")/g, (m, a, old, b) =>
    moved.has(old) ? `${a}${moved.get(old)}${b}` : m,
  )
  xml = xml.replace(/<p:cTn\b[^>]*>/, (open) => {
    let o = open.replace(/\s(?:grpId|nodeType)="[^"]*"/g, '')
    // a node PowerPoint wrote without a build group (Fill Color) stays without one
    const grp = hasBuild(p.a) ? ` grpId="${p.grpId}"` : ''
    o = o.replace(/>$/, `${grp} nodeType="${NODE_TYPE[p.a.trigger]}">`)
    return o
  })
  return xml.replace(
    /(<p:stCondLst><p:cond delay=")[^"]*(")/,
    (_m, a, b) => `${a}${delayOf(p.a)}${b}`,
  )
}

/**
 * The <p:par> of a step with one for every block in it. `seqId` = the main sequence, whose start
 * is what starts a step that waits for no click; a trigger's sequence is started by its click.
 */
function stepParXml(gen: IdGen, step: Step, seqId?: number): string {
  const start = !step.auto
    ? '<p:cond delay="indefinite"/>'
    : seqId === undefined
      ? '<p:cond delay="0"/>'
      : `<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="${seqId}"/></p:cond>`
  const par = (conditions: string, children: () => string): string =>
    `<p:par><p:cTn id="${gen.next()}" fill="hold"><p:stCondLst>${conditions}</p:stCondLst>` +
    `<p:childTnLst>${children()}</p:childTnLst></p:cTn></p:par>`
  return par(start, () =>
    step.blocks
      .map((block) =>
        par(`<p:cond delay="${block.startMs}"/>`, () =>
          block.items.map((p) => effectParXml(gen, p)).join(''),
        ),
      )
      .join(''),
  )
}

/**
 * The build entry of a shape animated paragraph by paragraph. When everything after the first
 * effect starts with the one before it, the text comes in at once: PowerPoint's Sequence > All at
 * Once, which it writes as build="allAtOnce". animBg says that the background has an effect too.
 */
function textEntryXml(effects: SlideAnimation[], grpId: number): string {
  const atOnce = effects.length > 1 && effects.slice(1).every((a) => a.trigger === 'withPrev')
  return (
    `<p:bldP spid="${effects[0]!.spid}" grpId="${grpId}" build="${atOnce ? 'allAtOnce' : 'p'}"` +
    `${effects.some((a) => a.background) ? ' animBg="1"' : ''}/>`
  )
}

/** The entries of the build list for effects placed on a slide: one for each group, as they first play. */
function buildEntries(
  placed: Placed[],
  wasEntry: (a: SlideAnimation) => string | undefined = () => undefined,
): Map<string, string> {
  const groups = new Map<string, Placed[]>()
  for (const p of placed) {
    if (!hasBuild(p.a)) continue
    const key = `${p.a.spid}:${p.grpId}`
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  const attr = (xml: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(xml)?.[1]
  return new Map(
    [...groups].map(([key, group]) => {
      const { a, grpId } = group[0]!
      const text = inTextBuild(a)
      const fresh = text
        ? textEntryXml(
            group.map((p) => p.a),
            grpId,
          )
        : buildEntryXml(a, grpId)
      // what a file says of a build beside this (its level, its order) stays while it is that build
      const was = wasEntry(a)
      const holds =
        was && (!text || ['build', 'animBg'].every((n) => attr(was, n) === attr(fresh, n)))
      return [key, holds ? was.replace(/\bgrpId="\d+"/, `grpId="${grpId}"`) : fresh]
    }),
  )
}

/** The bldP list for a full rebuild. */
function bldPsXml(all: SlideAnimation[], orig?: OrigBuilds): string {
  const builds = new BuildGroups()
  const taken = new Set<SlideAnimation>()
  // the entry an effect had in the file: a kept effect names its group, any other is found by what it is
  const entryOf = (a: SlideAnimation): string | undefined => {
    if (!orig) return undefined
    const named = keptGrp(a)
    if (named != null) return orig.entries.get(`${a.spid}:${named}`)
    const was = orig.effects.find((o) => !taken.has(o.a) && sameEffect(o.a, a))
    if (!was) return undefined
    taken.add(was.a)
    return orig.entries.get(`${a.spid}:${was.grp}`)
  }
  const placed = all.map((a) => ({ a, grpId: builds.take(a) }))
  return inStack([...buildEntries(placed, entryOf).values()].join(''), all)
}

/**
 * <p:video>/<p:audio> media timeline node PowerPoint keeps beside the main sequence for
 * every media shape driven by media commands (the cmd alone does not start playback).
 * A sound stops when the next one starts; a video has no end but its own.
 */
function mediaNodeXml(gen: IdGen, spid: number, kind: 'video' | 'audio'): string {
  const tag = kind === 'video' ? 'p:video' : 'p:audio'
  const end =
    kind === 'audio'
      ? '<p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>'
      : ''
  return (
    `<${tag}><p:cMediaNode vol="80000">` +
    `<p:cTn id="${gen.next()}" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>${end}</p:cTn>` +
    `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></${tag}>`
  )
}

/** Media nodes missing from `existing` (tmRoot childTnLst content) for the media effects in anims. */
function missingMediaNodesXml(gen: IdGen, anims: SlideAnimation[], existing: string): string {
  const seen = new Set<number>()
  let out = ''
  for (const a of anims) {
    if (!isMediaEffect(a.effect) || !a.mediaKind || seen.has(a.spid)) continue
    seen.add(a.spid)
    const has = [...existing.matchAll(/<p:(video|audio)\b[^>]*>[\s\S]*?<\/p:\1>/g)].some((m) =>
      new RegExp(`<p:spTgt spid="${a.spid}"`).test(m[0]),
    )
    if (!has) out += mediaNodeXml(gen, a.spid, a.mediaKind)
  }
  return out
}

export function buildTimingXml(anims: SlideAnimation[]): string {
  if (anims.length === 0) return ''
  let idCounter = 0
  const gen: IdGen = { next: () => ++idCounter }
  const rootId = gen.next() // 1 tmRoot
  const seqId = gen.next() // 2 mainSeq

  const stepsXml = placeAnims(anims)
    .map((step) => stepParXml(gen, step, seqId))
    .join('')

  const bldPs = bldPsXml(anims)
  const mediaNodes = missingMediaNodesXml(gen, anims, '')

  return (
    '<p:timing><p:tnLst><p:par>' +
    `<p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>` +
    '<p:seq concurrent="1" nextAc="seek">' +
    `<p:cTn id="${seqId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${stepsXml}</p:childTnLst></p:cTn>` +
    '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>' +
    '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>' +
    `</p:seq>${mediaNodes}</p:childTnLst></p:cTn>` +
    '</p:par></p:tnLst>' +
    (bldPs ? `<p:bldLst>${bldPs}</p:bldLst>` : '') +
    '</p:timing>'
  )
}

const TIMING_RE = /<p:timing\b[^>]*\/>|<p:timing\b[^>]*>[\s\S]*?<\/p:timing>/

/** Content span of the mainSeq cTn; returns null when there is no main sequence. */
function mainSeqSpan(timing: string): { start: number; end: number } | null {
  const m = /<p:cTn\b[^>]*\bnodeType="mainSeq"[^>]*>/.exec(timing)
  if (!m) return null
  const start = m.index + m[0].length
  return { start, end: findCTnEnd(timing, start) }
}

/** Whether the tmRoot cTn's childTnLst has no children left (after removing the main sequence, decides whether the whole timing is still meaningful). */
function rootChildTnLstEmpty(timing: string): boolean {
  const rootM = /<p:cTn\b[^>]*\bnodeType="tmRoot"[^>]*>/.exec(timing)
  if (!rootM) return true
  const childOpen = timing.indexOf('<p:childTnLst>', rootM.index + rootM[0].length)
  if (childOpen < 0) return true
  const childClose = findBalancedClose(timing, childOpen, 'p:childTnLst')
  if (childClose < 0) return true
  return !timing.slice(childOpen + '<p:childTnLst>'.length, childClose).trim()
}

const AS_ONE_RE = /<p:bldGraphic\b[^>]*\bspid="(\d+)"[^>]*><p:bldAsOne\/><\/p:bldGraphic>/g

/**
 * A chart's as-one entries are written again from the list, and go with its last effect;
 * one built in parts stays, and is not doubled.
 */
function chartEntries(ours: string, kept: string, anims: SlideAnimation[], timing: string): string {
  const charts = new Set(
    anims.filter((a) => TARGET_KIND.get(a) === 'chart').map((a) => String(a.spid)),
  )
  const rest = kept.replace(AS_ONE_RE, (m, spid: string) =>
    charts.has(spid) || !timing.includes(`<p:spTgt spid="${spid}"`) ? '' : m,
  )
  return (
    ours.replace(AS_ONE_RE, (m) => (rest.includes(m.slice(0, m.indexOf('>') + 1)) ? '' : m)) + rest
  )
}

/** Strip all <p:bldP> from bldLst and write ours; bldDgm/bldOleChart/bldGraphic etc. are kept. */
function rebuildBldLst(timing: string, anims: SlideAnimation[], orig?: OrigBuilds): string {
  const ours = bldPsXml(anims, orig)
  const bldOpen = /<p:bldLst\b[^>]*>/.exec(timing)
  if (!bldOpen) {
    if (!ours) return timing
    const tEnd = timing.lastIndexOf('</p:timing>')
    if (tEnd < 0) return timing
    return timing.slice(0, tEnd) + `<p:bldLst>${ours}</p:bldLst>` + timing.slice(tEnd)
  }
  const close = findBalancedClose(timing, bldOpen.index, 'p:bldLst')
  if (close < 0) return timing
  const inner = timing.slice(bldOpen.index + bldOpen[0].length, close)
  const kept = inner.replace(/<p:bldP\b[^>]*\/>|<p:bldP\b[^>]*>[\s\S]*?<\/p:bldP>/g, '')
  const newInner = inStack(chartEntries(ours, kept, anims, timing), anims)
  const replacement = newInner ? `<p:bldLst>${newInner}</p:bldLst>` : ''
  return timing.slice(0, bldOpen.index) + replacement + timing.slice(close + '</p:bldLst>'.length)
}

/**
 * Overwrite-style rebuild that only touches the main sequence: the mainSeq childTnLst
 * is replaced with new effect groups; unmodeled siblings (interactiveSeq, media
 * timelines, ...) keep their original bytes; bldP is rewritten, other bld* kept.
 * Empty anims removes the whole <p:seq> (main sequence); if the root childTnLst becomes
 * empty as a result, returns '' (delete the timing).
 * Returns null when the structure is unexpected; the caller falls back to a fresh build.
 */
function rebuildTimingPreservingXml(
  timing: string,
  anims: SlideAnimation[],
  orig: OrigBuilds,
): string | null {
  const seqCtnM = /<p:cTn\b[^>]*\bnodeType="mainSeq"[^>]*>/.exec(timing)
  let newTiming: string
  if (anims.length === 0) {
    if (!seqCtnM) return rebuildBldLst(timing, anims, orig)
    const seqStart = timing.lastIndexOf('<p:seq', seqCtnM.index)
    if (seqStart < 0) return null
    const seqClose = findBalancedClose(timing, seqStart, 'p:seq')
    if (seqClose < 0) return null
    newTiming = timing.slice(0, seqStart) + timing.slice(seqClose + '</p:seq>'.length)
    newTiming = rebuildBldLst(newTiming, anims, orig)
    return rootChildTnLstEmpty(newTiming) ? '' : newTiming
  }

  const gen = makeGenAfterMaxId(timing)
  const stepsXml = (seqId: number): string =>
    placeAnims(anims)
      .map((step) => stepParXml(gen, step, seqId))
      .join('')
  if (seqCtnM) {
    const childOpen = timing.indexOf('<p:childTnLst>', seqCtnM.index + seqCtnM[0].length)
    if (childOpen < 0) return null
    const childClose = findBalancedClose(timing, childOpen, 'p:childTnLst')
    if (childClose < 0) return null
    const seqId = Number(/\bid="(\d+)"/.exec(seqCtnM[0])?.[1] ?? NaN)
    if (!Number.isFinite(seqId)) return null
    newTiming =
      timing.slice(0, childOpen + '<p:childTnLst>'.length) +
      stepsXml(seqId) +
      timing.slice(childClose)
  } else {
    // Original timing has no main sequence (only trigger/media nodes): insert a brand-new <p:seq> at the end of the tmRoot childTnLst
    const rootM = /<p:cTn\b[^>]*\bnodeType="tmRoot"[^>]*>/.exec(timing)
    if (!rootM) return null
    const childOpen = timing.indexOf('<p:childTnLst>', rootM.index + rootM[0].length)
    if (childOpen < 0) return null
    const childClose = findBalancedClose(timing, childOpen, 'p:childTnLst')
    if (childClose < 0) return null
    const seqId = gen.next()
    const seqXml =
      '<p:seq concurrent="1" nextAc="seek">' +
      `<p:cTn id="${seqId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${stepsXml(seqId)}</p:childTnLst></p:cTn>` +
      '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>' +
      '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>' +
      '</p:seq>'
    newTiming = timing.slice(0, childClose) + seqXml + timing.slice(childClose)
  }
  newTiming = appendMissingMediaNodes(newTiming, anims, gen)
  return rebuildBldLst(newTiming, anims, orig)
}

function appendMissingMediaNodes(timing: string, anims: SlideAnimation[], gen: IdGen): string {
  const rootM = /<p:cTn\b[^>]*\bnodeType="tmRoot"[^>]*>/.exec(timing)
  if (!rootM) return timing
  const childOpen = timing.indexOf('<p:childTnLst>', rootM.index + rootM[0].length)
  if (childOpen < 0) return timing
  const childClose = findBalancedClose(timing, childOpen, 'p:childTnLst')
  if (childClose < 0) return timing
  const add = missingMediaNodesXml(gen, anims, timing.slice(childOpen, childClose))
  return add ? timing.slice(0, childClose) + add + timing.slice(childClose) : timing
}

/**
 * In-place patch of the bodySuffix's <p:timing> (schema order: after transition, before extLst).
 * With an existing timing, only the main sequence is rebuilt and unmodeled sibling
 * nodes are kept; empty anims removes the main sequence (the timing stays if other
 * nodes remain, and is removed only when fully empty). Returns the new bodySuffix.
 */
export function patchSlideTimingXml(bodySuffix: string, anims: SlideAnimation[]): string {
  const main = anims.filter((a) => a.triggerSpid == null)
  const triggered = anims.filter((a) => a.triggerSpid != null)
  const orig = origBuildsOf(bodySuffix)
  const body = patchMainTimingXml(bodySuffix, main, orig)
  const had = readSlideTimingXml(bodySuffix).some((a) => a.triggerSpid != null)
  if (!had && triggered.length === 0) return body
  // the main rebuild wrote the build list and placed its sequence for the main effects alone:
  // the triggered sequences go back in after it, with their build entries
  return writeTriggerSeqs(body, main, triggered, orig)
}

function patchMainTimingXml(bodySuffix: string, anims: SlideAnimation[], orig: OrigBuilds): string {
  const timingM = TIMING_RE.exec(bodySuffix)
  if (timingM) {
    const rebuilt = rebuildTimingPreservingXml(timingM[0], anims, orig)
    if (rebuilt != null)
      return (
        bodySuffix.slice(0, timingM.index) +
        rebuilt +
        bodySuffix.slice(timingM.index + timingM[0].length)
      )
  }
  const stripped = bodySuffix.replace(TIMING_RE, '')
  if (anims.length === 0) return stripped
  const xml = buildTimingXml(anims)
  // Insertion point: before </p:sld>; with a slide-level <p:extLst> (legal after
  // timing, but PowerPoint emits timing first), insert before the last extLst
  const ext = stripped.lastIndexOf('<p:extLst')
  const sldEnd = stripped.lastIndexOf('</p:sld>')
  const at = ext >= 0 ? ext : sldEnd
  if (at < 0) return stripped
  return stripped.slice(0, at) + xml + stripped.slice(at)
}

// ── Read: <p:timing> → SlideAnimation[] ────────────────────────────────

/** Balanced scan: from openEnd (end of the open tag) find the matching </p:cTn>, returning the content end. */
function findCTnEnd(xml: string, openEnd: number): number {
  const re = /<p:cTn\b[^>]*?(\/?)>|<\/p:cTn>/g
  re.lastIndex = openEnd
  let depth = 1
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    if (m[0] === '</p:cTn>') {
      depth--
      if (depth === 0) return m.index
    } else if (m[1] !== '/') {
      depth++
    }
  }
  return xml.length
}

interface TriggerSeq {
  /** the shape whose click starts the sequence */
  spid: number
  /** content span of the interactiveSeq cTn */
  start: number
  end: number
  /** span of the whole <p:seq> */
  seqStart: number
  seqEnd: number
}

/**
 * The interactive sequences the model covers: started by a click on a shape
 * and holding entrance, emphasis, exit or path effects. Anything else (a
 * video's own click-to-pause sequence, bookmark triggers, empty sequences)
 * stays unmodeled and keeps its bytes.
 */
function triggerSeqs(timing: string): TriggerSeq[] {
  const out: TriggerSeq[] = []
  const re = /<p:cTn\b[^>]*\bnodeType="interactiveSeq"[^>]*>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(timing)) !== null) {
    const start = m.index + m[0].length
    const end = findCTnEnd(timing, start)
    re.lastIndex = end
    const body = timing.slice(start, end)
    const cond =
      /^\s*<p:stCondLst><p:cond\b[^>]*\bevt="onClick"[^>]*><p:tgtEl><p:spTgt\s[^>]*\bspid="(\d+)"[^>]*\/><\/p:tgtEl><\/p:cond><\/p:stCondLst>/.exec(
        body,
      )
    const classes = [...body.matchAll(/\bpresetClass="([^"]*)"/g)].map((c) => c[1])
    if (!cond || classes.length === 0 || classes.includes('mediacall')) continue
    const seqStart = timing.lastIndexOf('<p:seq', m.index)
    const seqClose = seqStart >= 0 ? findBalancedClose(timing, seqStart, 'p:seq') : -1
    if (seqClose < 0) continue
    out.push({
      spid: Number(cond[1]),
      start,
      end,
      seqStart,
      seqEnd: seqClose + '</p:seq>'.length,
    })
  }
  return out
}

/** One shape's interactive sequence, in the form PowerPoint writes it. */
function triggerSeqXml(gen: IdGen, spid: number, steps: Step[]): string {
  const click = `<p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cond>`
  const seqId = gen.next()
  // the trigger click itself starts the first step
  const stepsXml = steps
    .map((step, i) => stepParXml(gen, i === 0 ? { ...step, auto: true } : step))
    .join('')
  return (
    '<p:seq concurrent="1" nextAc="seek">' +
    `<p:cTn id="${seqId}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">` +
    `<p:stCondLst>${click}</p:stCondLst>` +
    '<p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync>' +
    `<p:childTnLst>${stepsXml}</p:childTnLst></p:cTn>` +
    `<p:nextCondLst>${click}</p:nextCondLst>` +
    '</p:seq>'
  )
}

const EMPTY_TIMING =
  '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">' +
  '<p:childTnLst></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'

function insertTiming(bodySuffix: string, xml: string): string {
  const ext = bodySuffix.lastIndexOf('<p:extLst')
  const at = ext >= 0 ? ext : bodySuffix.lastIndexOf('</p:sld>')
  return at < 0 ? bodySuffix : bodySuffix.slice(0, at) + xml + bodySuffix.slice(at)
}

/** Effects by the shape that triggers them, in the order the shapes first appear. */
function byTrigger(triggered: SlideAnimation[]): Map<number, SlideAnimation[]> {
  const groups = new Map<number, SlideAnimation[]>()
  for (const a of triggered) {
    const list = groups.get(a.triggerSpid!) ?? []
    list.push(a)
    groups.set(a.triggerSpid!, list)
  }
  return groups
}

/**
 * Rewrites the modeled interactive sequences from `triggered` (the main
 * sequence is already as `main` says). Unmodeled timing nodes keep their bytes.
 */
function writeTriggerSeqs(
  bodySuffix: string,
  main: SlideAnimation[],
  triggered: SlideAnimation[],
  orig: OrigBuilds,
): string {
  let body = bodySuffix
  let timingM = TIMING_RE.exec(body)
  if (timingM) {
    let timing = timingM[0]
    for (const t of triggerSeqs(timing).reverse()) {
      timing = timing.slice(0, t.seqStart) + timing.slice(t.seqEnd)
    }
    body = body.slice(0, timingM.index) + timing + body.slice(timingM.index + timingM[0].length)
  }
  const groups = byTrigger(triggered)
  if (groups.size > 0) {
    if (!TIMING_RE.test(body)) body = insertTiming(body, EMPTY_TIMING)
    timingM = TIMING_RE.exec(body)!
    let timing = timingM[0]
    const rootM = /<p:cTn\b[^>]*\bnodeType="tmRoot"[^>]*>/.exec(timing)
    const childOpen = rootM ? timing.indexOf('<p:childTnLst>', rootM.index + rootM[0].length) : -1
    const childClose = childOpen >= 0 ? findBalancedClose(timing, childOpen, 'p:childTnLst') : -1
    if (childClose < 0) return bodySuffix
    const gen = makeGenAfterMaxId(timing)
    // build groups continue each shape's count from the effects written before
    const builds = new BuildGroups()
    for (const a of main) builds.take(a)
    let seqs = ''
    const ordered: SlideAnimation[] = []
    for (const [spid, list] of groups) {
      seqs += triggerSeqXml(gen, spid, placeAnims(list, builds))
      ordered.push(...list)
    }
    // after the main sequence, ahead of the media nodes
    const firstMedia = timing.slice(childOpen, childClose).search(/<p:(?:video|audio)\b/)
    const mainEnd = mainSeqEnd(timing)
    const at = Math.max(firstMedia >= 0 ? childOpen + firstMedia : childClose, mainEnd)
    timing = rebuildBldLst(
      timing.slice(0, at) + seqs + timing.slice(at),
      [...main, ...ordered],
      orig,
    )
    body = body.slice(0, timingM.index) + timing + body.slice(timingM.index + timingM[0].length)
  }
  const left = TIMING_RE.exec(body)
  if (left && rootChildTnLstEmpty(left[0])) body = body.replace(TIMING_RE, '')
  return body
}

/** The body with a media node for the shape, where it has none. */
export function withMediaNode(bodySuffix: string, spid: number, kind: 'video' | 'audio'): string {
  const body = TIMING_RE.test(bodySuffix) ? bodySuffix : insertTiming(bodySuffix, EMPTY_TIMING)
  const media: SlideAnimation = {
    spid,
    effect: 'mediaPlay',
    trigger: 'onClick',
    durationMs: 1,
    delayMs: 0,
    mediaKind: kind,
  }
  return body.replace(TIMING_RE, (timing) =>
    appendMissingMediaNodes(timing, [media], makeGenAfterMaxId(timing)),
  )
}

/** The sequence a click on a video or a sound itself starts, holding nothing but its own command. */
function ownClickSeqs(timing: string, spid: number): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = []
  for (const m of timing.matchAll(/<p:cTn\b[^>]*\bnodeType="interactiveSeq"[^>]*>/g)) {
    const start = timing.lastIndexOf('<p:seq', m.index)
    const close = start >= 0 ? findBalancedClose(timing, start, 'p:seq') : -1
    if (close < 0) continue
    const seq = timing.slice(start, close)
    const effects = [...seq.matchAll(/\bpresetClass="([^"]*)"/g)].map((c) => c[1])
    const shapes = [...seq.matchAll(/<p:spTgt\b[^>]*\bspid="(\d+)"/g)].map((c) => Number(c[1]))
    if (effects.length === 1 && effects[0] === 'mediacall' && shapes.every((id) => id === spid))
      out.push({ start, end: close + '</p:seq>'.length })
  }
  return out
}

/** Sets what a click on the media itself does: the one command, or nothing (null). */
export function withOwnClick(
  bodySuffix: string,
  spid: number,
  kind: 'video' | 'audio',
  effect: 'mediaPlay' | 'mediaPause' | null,
): string {
  const body = effect ? withMediaNode(bodySuffix, spid, kind) : bodySuffix
  const timingM = TIMING_RE.exec(body)
  if (!timingM) return body
  let timing = timingM[0]
  for (const seq of ownClickSeqs(timing, spid).reverse())
    timing = timing.slice(0, seq.start) + timing.slice(seq.end)
  if (effect) {
    const step = placeAnims([
      { spid, effect, trigger: 'onClick', durationMs: 1, delayMs: 0, mediaKind: kind },
    ])
    const seq = triggerSeqXml(makeGenAfterMaxId(timing), spid, step)
    // after the sequences there are, ahead of the media nodes
    const at = timing.search(/<p:(?:video|audio)\b/)
    timing = timing.slice(0, at) + seq + timing.slice(at)
  }
  return (
    body.slice(0, timingM.index) +
    (rootChildTnLstEmpty(timing) ? '' : timing) +
    body.slice(timingM.index + timingM[0].length)
  )
}

/** Where the main sequence's <p:seq> ends; -1 without one. */
function mainSeqEnd(timing: string): number {
  const ctn = /<p:cTn\b[^>]*\bnodeType="mainSeq"[^>]*>/.exec(timing)
  const start = ctn ? timing.lastIndexOf('<p:seq', ctn.index) : -1
  const close = start >= 0 ? findBalancedClose(timing, start, 'p:seq') : -1
  return close < 0 ? -1 : close + '</p:seq>'.length
}

function sameAnims(a: SlideAnimation[], b: SlideAnimation[]): boolean {
  return a.length === b.length && a.every((x, i) => animEq(x, b[i]!))
}

/** Read the bodySuffix's animation list (for UI echo + slideshow): every effect cTn carrying presetClass. */
export function readSlideTimingXml(bodySuffix: string): SlideAnimation[] {
  // p:pRg is the schema's name for a paragraph target and what PowerPoint writes; files this
  // app saved before it wrote that carry p:pgRg. Read as the same thing from the start, so an
  // old file's effects are still recognised as what this writer writes, and are saved right.
  const timing = TIMING_RE.exec(bodySuffix)?.[0]?.replace(/<p:pgRg\b/g, '<p:pRg')
  if (!timing) return []
  const seq = mainSeqSpan(timing)
  const around = parsAround(timing)
  const main = seq ? readEffectsIn(timing, seq, around) : []
  // an effect a shape's click triggers follows the slide's own order, marked with that shape
  const triggered = triggerSeqs(timing).flatMap((t) =>
    readEffectsIn(timing, t, around).map((a) => {
      const own = { ...a, triggerSpid: t.spid }
      READ_GRP.set(own, READ_GRP.get(a) ?? null)
      return own
    }),
  )
  return [...main, ...triggered]
}

/**
 * The diagram shape an effect kept as it came plays on: the model id its target names
 * (`<a:dgm id>`), which the diagram's drawing gives the shape too. Null for an effect on
 * the whole object, and for one on the diagram's background.
 */
export function animDiagramPart(presetXml: string | undefined): string | null {
  const m = presetXml && /<p:graphicEl>\s*<a:dgm\b([^>]*)\/?>/.exec(presetXml)
  if (!m || /\bbldStep="bg"/.test(m[1]!)) return null
  return /\bid="([^"]*)"/.exec(m[1]!)?.[1] ?? null
}

/** Whether the effect names a part of a diagram at all, its background included */
export const animOnDiagramPart = (presetXml: string | undefined): boolean =>
  !!presetXml && /<p:graphicEl>\s*<a:dgm\b/.test(presetXml)

/** The relationship id of the sound an effect kept as it came plays as it starts; null without one. */
export function animEffectSound(presetXml: string | undefined): string | null {
  return (presetXml && /<p:sndTgt\b[^>]*\br:embed="([^"]+)"/.exec(presetXml)?.[1]) || null
}

/** How many passes an effect holds what follows it for: its repeat count, one without or when open-ended. */
function passesOf(par: string | null | undefined): number {
  const repeat = par ? parRepeat(par) : null
  return typeof repeat === 'number' ? repeat : 1
}

/** The <p:par> that each <p:par> of a timing is in, by where they start */
function parsAround(timing: string): Map<number, number> {
  const around = new Map<number, number>()
  const open: number[] = []
  for (const m of timing.matchAll(/<p:par\b[^>]*?(\/?)>|<\/p:par>/g)) {
    if (m[0] === '</p:par>') {
      open.pop()
      continue
    }
    if (open.length) around.set(m.index, open.at(-1)!)
    if (m[1] !== '/') open.push(m.index)
  }
  return around
}

/**
 * Reads the delays of effects one after another, from where each of them stands in the timing.
 * PowerPoint gives every block a <p:par> of its own. Files this app saved before it did have one
 * for a whole step, in which a delay counts from the click.
 */
class DelayReader {
  private par: number | undefined
  /** From the click: the block, the effect read last, and the end of what the block holds so far */
  private blockMs = 0
  private startMs = 0
  private endMs = 0

  constructor(
    private readonly timing: string,
    private readonly around: ReadonlyMap<number, number>,
  ) {}

  /** `at` = where the effect's own <p:par> starts, `own` = the delay it has there */
  read(at: number, own: number, trigger: AnimTrigger): number {
    const par = this.around.get(at)
    const parMs = par === undefined ? 0 : ownDelayOf(this.timing, par)
    this.startMs = parMs + own
    if (par === undefined || par !== this.par) {
      this.par = par
      this.blockMs = parMs
      this.endMs = 0
    } else if (trigger === 'afterPrev') {
      this.blockMs = Math.min(this.endMs, this.startMs)
      this.endMs = 0
    }
    return this.startMs - this.blockMs
  }

  /** What was read last takes this long. No time at all was a millisecond in those files. */
  lasts(ms: number): void {
    this.endMs = Math.max(this.endMs, this.startMs + Math.max(1, ms))
  }
}

/** The delay of the <p:par> that starts there; none for one that waits for a click */
const ownDelayOf = (timing: string, at: number): number =>
  Number(
    /^<p:par\b[^>]*>\s*<p:cTn\b[^>]*>\s*<p:stCondLst>\s*<p:cond delay="(\d+)"/.exec(
      timing.slice(at, at + 400),
    )?.[1] ?? 0,
  )

function readEffectsIn(
  timing: string,
  seq: { start: number; end: number },
  around: ReadonlyMap<number, number>,
): SlideAnimation[] {
  const out: SlideAnimation[] = []
  const delays = new DelayReader(timing, around)
  const re = /<p:cTn\b([^>]*\bpresetClass="[^"]*"[^>]*)>/g
  re.lastIndex = seq.start
  let m: RegExpExecArray | null
  while ((m = re.exec(timing)) !== null && m.index < seq.end) {
    const attrs = m[1]!
    const cls = /\bpresetClass="([^"]*)"/.exec(attrs)?.[1] ?? 'entr'
    const pid = Number(/\bpresetID="(\d+)"/.exec(attrs)?.[1] ?? '0')
    const psub = Number(/\bpresetSubtype="(\d+)"/.exec(attrs)?.[1] ?? '0')
    const nodeType = /\bnodeType="([^"]*)"/.exec(attrs)?.[1] ?? 'clickEffect'
    const trigger: AnimTrigger =
      nodeType === 'withEffect' ? 'withPrev' : nodeType === 'afterEffect' ? 'afterPrev' : 'onClick'
    const bodyEnd = findCTnEnd(timing, re.lastIndex)
    const body = timing.slice(re.lastIndex, bodyEnd)
    re.lastIndex = bodyEnd

    const spidM = /<p:spTgt\s[^>]*\bspid="(\d+)"/.exec(body)
    if (!spidM) continue
    const spid = Number(spidM[1])
    let durationMs = behaviorsEndMs(body)
    let effect = effectFromPreset(cls, pid)
    // the command says more than the presetID
    if (cls === 'mediacall')
      effect = mediaEffectFromCmd(/<p:cmd\b[^>]*\bcmd="([^"]*)"/.exec(body)?.[1] ?? '') ?? effect
    if (effect === 'appear' || effect === 'disappear' || isMediaEffect(effect)) durationMs = 0
    const parStart = timing.lastIndexOf('<p:par', m.index)
    const parClose = parStart >= 0 ? findBalancedClose(timing, parStart, 'p:par') : -1
    const parXml = parClose >= 0 ? timing.slice(parStart, parClose + '</p:par>'.length) : null
    const pgM = /<p:pRg\s[^>]*\bst="(\d+)"/.exec(body)
    const target: Target = {
      spid,
      ...(pgM ? { paragraph: Number(pgM[1]) } : {}),
      ...(/<p:spTgt\s[^>]*>\s*<p:bg\/>/.test(body) ? { background: true } : {}),
    }
    const option = parXml ? variantOfPar(parXml, cls, pid, psub, target, body) : null
    const presetKind = option ? option.kind : PRESET_KIND_BY_ID.get(`${cls}:${pid}`)

    const own = Number(/^\s*<p:stCondLst><p:cond delay="(\d+)"/.exec(body)?.[1] ?? '0')
    const delayMs = delays.read(parStart, own, trigger)
    const anim: SlideAnimation = { ...target, effect, trigger, durationMs, delayMs }
    const grpAttr = /\bgrpId="(\d+)"/.exec(attrs)?.[1]
    READ_GRP.set(anim, grpAttr === undefined ? null : Number(grpAttr))
    // a preset and its options, but for a node that is what one of the effects written by hand gives
    if (presetKind && parXml) {
      const named = presetKindOfPar(parXml, presetKind, target, body, option?.variant)
      if (named) anim.durationMs = named.durationMs
      if (named || option || !modeledEffect(cls, pid) || !writtenHere(parXml, anim))
        anim.effect = presetKind
    }
    if (option) anim.variant = option.variant
    if (anim.effect === 'motionPath') {
      // Path read-back: drop the " E" end marker added on write, restoring the user path
      const path = /<p:animMotion\b[^>]*\bpath="([^"]*)"/.exec(body)?.[1]
      anim.motionPath = (path ?? DEFAULT_MOTION_PATH).replace(/\s*E$/, '').trim()
      if (/<p:animMotion\b[^>]*\bpathEditMode="fixed"/.test(body)) anim.pathLocked = true
      if (parXml && motionPathPresetOf(pid) && writtenHere(parXml, { ...anim, pathPreset: pid }))
        anim.pathPreset = pid
    }
    const direction = directionFromPreset(anim.effect, psub)
    if (direction && psub !== presetIdsOf(anim.effect).sub) anim.direction = direction
    // whatever the writer here would not give keeps its bytes: an easing, a repeat, a sound, a wait
    // between letters, a part of the object, a look PowerPoint draws its own way
    if (parXml && !writtenHere(parXml, anim)) {
      anim.presetXml = parXml
      anim.preset = { id: pid, cls, sub: psub }
    }

    delays.lasts(spanMs(anim))
    out.push(anim)
  }
  return out
}

// ── Incremental write-back (keeps unmodeled timing nodes) ──────────────

function animEq(x: SlideAnimation, y: SlideAnimation): boolean {
  return (
    sameTarget(x, y) &&
    x.effect === y.effect &&
    x.trigger === y.trigger &&
    x.durationMs === y.durationMs &&
    x.delayMs === y.delayMs &&
    (x.motionPath ?? null) === (y.motionPath ?? null) &&
    (x.pathPreset ?? null) === (y.pathPreset ?? null) &&
    !x.pathLocked === !y.pathLocked &&
    (x.direction ?? null) === (y.direction ?? null) &&
    (x.variant ?? null) === (y.variant ?? null) &&
    (x.presetXml ?? null) === (y.presetXml ?? null) &&
    (x.triggerSpid ?? null) === (y.triggerSpid ?? null)
  )
}

/** Balanced scan for the matching close tag: openStart points at the '<' of <tag …>; returns the start of </tag>, or -1 if not found. */
function findBalancedClose(xml: string, openStart: number, tag: string): number {
  const re = new RegExp(`<${tag}\\b[^>]*?(/?)>|</${tag}>`, 'g')
  re.lastIndex = openStart
  let depth = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    if (m[0].startsWith(`</`)) {
      depth--
      if (depth === 0) return m.index
    } else if (m[1] !== '/') {
      depth++
    }
  }
  return -1
}

/** Span in the timing of the nth effect <p:par> (cTn with presetClass inside the main sequence); order matches readSlideTimingXml. */
function nthEffectParSpan(timing: string, n: number): { start: number; end: number } | null {
  const seq = mainSeqSpan(timing)
  if (!seq) return null
  const re = /<p:cTn\b[^>]*\bpresetClass="[^"]*"[^>]*>/g
  re.lastIndex = seq.start
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(timing)) !== null && m.index < seq.end) {
    if (i++ < n) {
      re.lastIndex = findCTnEnd(timing, re.lastIndex)
      continue
    }
    const parStart = timing.lastIndexOf('<p:par', m.index)
    if (parStart < 0) return null
    const closeAt = findBalancedClose(timing, parStart, 'p:par')
    if (closeAt < 0) return null
    return { start: parStart, end: closeAt + '</p:par>'.length }
  }
  return null
}

/** Largest numeric id already in the timing; incrementally generated cTn ids continue after it (unique within the slide). */
function makeGenAfterMaxId(timing: string): IdGen {
  let maxId = 0
  for (const m of timing.matchAll(/\bid="(\d+)"/g)) maxId = Math.max(maxId, Number(m[1]))
  let c = maxId
  return { next: () => ++c }
}

/** Append bldP into <p:bldLst> (created before </p:timing> if missing). Existing (spid,grpId) pairs are skipped. */
function appendBldPs(timing: string, items: Placed[], all: SlideAnimation[]): string {
  const seen = new Set<string>()
  for (const m of timing.matchAll(
    /<p:bld(?:P|Graphic)\b[^>]*\bspid="(\d+)"[^>]*\bgrpId="(\d+)"/g,
  )) {
    seen.add(`${m[1]}:${m[2]}`)
  }
  const add = [...buildEntries(items)]
    .flatMap(([key, xml]) => (seen.has(key) ? [] : [xml]))
    .join('')
  if (!add) return timing
  const bldEnd = timing.lastIndexOf('</p:bldLst>')
  if (bldEnd >= 0) {
    const open = /<p:bldLst\b[^>]*>/.exec(timing)!
    const from = open.index + open[0].length
    return (
      timing.slice(0, from) + inStack(timing.slice(from, bldEnd) + add, all) + timing.slice(bldEnd)
    )
  }
  const tEnd = timing.lastIndexOf('</p:timing>')
  if (tEnd < 0) return timing
  return timing.slice(0, tEnd) + `<p:bldLst>${inStack(add, all)}</p:bldLst>` + timing.slice(tEnd)
}

/**
 * Incremental <p:timing> patch: touches only the affected effect nodes; unmodeled
 * sibling nodes (interactive trigger sequences, text-level animations, media
 * timelines, ...) keep their original bytes. Two supported shapes:
 *   A. Pure append (old list is a prefix of the new one, and the first added item
 *      is onClick) → new click groups are inserted at the end of the mainSeq;
 *   B. Tail single-item edit (same length, only one item changed, trigger/target
 *      unchanged, and no chained dependency after it) → replace that effect's
 *      <p:par> wholesale.
 * Everything else (delete/reorder/trigger change) returns null and the caller
 * falls back to a full rebuild.
 */
export function patchSlideTimingIncrementalXml(
  bodySuffix: string,
  all: SlideAnimation[],
): string | null {
  const timingM = TIMING_RE.exec(bodySuffix)
  if (!timingM) return null
  const timing = timingM[0]
  const before = readSlideTimingXml(bodySuffix)
  const triggered = (list: SlideAnimation[]) => list.filter((a) => a.triggerSpid != null)
  // a change among the triggered effects is a full rebuild; the main sequence is patched below
  if (!sameAnims(triggered(before), triggered(all))) return null
  const old = before.filter((a) => a.triggerSpid == null)
  const anims = all.filter((a) => a.triggerSpid == null)
  if (!old.length || !anims.length) return null
  const splice = (newTiming: string) =>
    bodySuffix.slice(0, timingM.index) + newTiming + bodySuffix.slice(timingM.index + timing.length)

  // A. Pure append
  if (anims.length > old.length && old.every((o, i) => animEq(o, anims[i]!))) {
    const added = anims.slice(old.length)
    if (added[0]!.trigger !== 'onClick') return null
    // a shape with a text build of its own, now or then: its entry can change with one effect more
    const onText = (a: SlideAnimation): boolean =>
      old.some((o) => o.spid === a.spid && (inTextBuild(o) || inTextBuild(a)))
    if (added.some(onText)) return null
    // a shape's build ids run on from the main sequence into the triggered ones: one more
    // main effect on a shape that has a triggered effect renumbers those, a full rebuild
    const triggeredSpids = new Set(triggered(all).map((a) => a.spid))
    if (added.some((a) => hasBuild(a) && triggeredSpids.has(a.spid))) return null
    const seqM = /<p:cTn\b[^>]*\bnodeType="mainSeq"[^>]*>/.exec(timing)
    if (!seqM) return null
    const childOpen = timing.indexOf('<p:childTnLst>', seqM.index + seqM[0].length)
    if (childOpen < 0) return null
    const childClose = findBalancedClose(timing, childOpen, 'p:childTnLst')
    if (childClose < 0) return null

    const gen = makeGenAfterMaxId(timing)
    const builds = new BuildGroups()
    for (const a of old) builds.take(a)
    const steps = placeAnims(added, builds)
    const stepsXml = steps.map((step) => stepParXml(gen, step)).join('')
    let newTiming = timing.slice(0, childClose) + stepsXml + timing.slice(childClose)
    newTiming = appendMissingMediaNodes(newTiming, added, gen)
    newTiming = appendBldPs(
      newTiming,
      steps.flatMap((step) => step.blocks).flatMap((block) => block.items),
      all,
    )
    return splice(newTiming)
  }

  // B. Tail single-item edit
  if (anims.length === old.length) {
    const diffIdx = anims.flatMap((a, i) => (animEq(a, old[i]!) ? [] : [i]))
    if (diffIdx.length !== 1) return null
    const i = diffIdx[0]!
    const o = old[i]!
    const a = anims[i]!
    // Trigger/target unchanged (another paragraph changes the bldP); no later withPrev/afterPrev chain depends on this item's start/end
    if (o.trigger !== a.trigger || !sameTarget(o, a)) return null
    const next = anims[i + 1]
    if (next && next.trigger !== 'onClick') return null
    const span = nthEffectParSpan(timing, i)
    // in a step this app saved as one block the delay on the node counts from the click
    if (!span || ownDelayOf(timing, span.start) !== o.delayMs) return null
    const gen = makeGenAfterMaxId(timing)
    // Keep the original cTn's grpId (bldP is keyed on it); recompute from the list only when missing
    const origGrpId = /\bgrpId="(\d+)"/.exec(timing.slice(span.start, span.end))?.[1]
    // an effect with no build entry loses the group an older save gave it, and its entry with it
    if (origGrpId != null && unbuilt(a)) return null
    const builds = new BuildGroups()
    const grpId =
      origGrpId != null
        ? Number(origGrpId)
        : anims.slice(0, i + 1).reduce((_g, x) => builds.take(x), 0)
    const par = effectParXml(gen, { a, grpId })
    return splice(timing.slice(0, span.start) + par + timing.slice(span.end))
  }

  return null
}

/**
 * Set the slide's full animation list. Tries the incremental patch first (append /
 * tail single-item edit, keeping unmodeled timing nodes); when inapplicable, falls
 * back to the overwrite-style full rebuild (writes bodySuffix, persisted with the
 * whole-slide rebuild on save).
 */
export function setSlideAnimations(slide: Slide, anims: SlideAnimation[]): void {
  // nothing to write: the timing stays byte for byte
  if (sameAnims(readSlideTimingXml(slide.bodySuffix), anims)) return
  knowTargets(slide, anims)
  slide.bodySuffix =
    patchSlideTimingIncrementalXml(slide.bodySuffix, anims) ??
    patchSlideTimingXml(slide.bodySuffix, anims)
  slide.structureDirty = true
}

/**
 * Takes effects out of the slide's timing, and lets what followed them in their step close up.
 * Only where the timing is what the writer here gives for its effects: a timing it does not know
 * whole just goes without them.
 */
function cutFromTiming(slide: Slide, cut: () => boolean): boolean {
  const alike = (a: string, b: string): boolean => {
    const unnumbered = (body: string) => body.replace(/(<p:(?:cTn id|r?tn val)=")\d+/g, '$1')
    return unnumbered(a) === unnumbered(b)
  }
  const written = (): string => {
    const anims = getSlideAnimations(slide)
    knowTargets(slide, anims)
    return patchSlideTimingXml(slide.bodySuffix, anims)
  }
  const known = alike(written(), slide.bodySuffix)
  if (!cut()) return false
  const closed = known ? written() : slide.bodySuffix
  if (!alike(closed, slide.bodySuffix)) slide.bodySuffix = closed
  slide.structureDirty = true
  return true
}

/**
 * PowerPoint's Group takes every Play, Pause and Stop off a video or audio it groups,
 * whoever starts it: the click effect, the click-to-pause sequence it gave the media and
 * a sequence another shape triggers. The media node stays, and so does every other
 * effect, byte for byte.
 */
export function dropMediaEffects(slide: Slide, spids: ReadonlySet<number>): void {
  if (spids.size && TIMING_RE.test(slide.bodySuffix))
    cutFromTiming(slide, () => cutMediaEffects(slide, spids))
}

function cutMediaEffects(slide: Slide, spids: ReadonlySet<number>): boolean {
  const timingM = TIMING_RE.exec(slide.bodySuffix)!
  let timing = timingM[0]
  const cmd = /<p:cmd\b[\s\S]*?<\/p:cmd>/g
  let dropped = false
  for (let m = cmd.exec(timing); m; m = cmd.exec(timing)) {
    if (!spids.has(Number(/<p:spTgt spid="(\d+)"/.exec(m[0])?.[1] ?? NaN))) continue
    const effect = enclosingTagSpan(timing, m.index, 'p:par')
    if (!effect) continue
    const targets = timing.slice(effect.start, effect.end).matchAll(/<p:spTgt spid="(\d+)"/g)
    if ([...targets].some((t) => !spids.has(Number(t[1])))) continue
    timing = timing.slice(0, effect.start) + timing.slice(effect.end)
    cmd.lastIndex = effect.start
    dropped = true
  }
  if (!dropped) return false
  for (let pass = 0; pass < MAX_TIMING_COLLAPSE_PASSES; pass++) {
    const prev = timing
    timing = timing.replace(/<p:par\b[^>]*>(?:(?!<p:par\b|<\/p:par>)[\s\S])*?<\/p:par>/g, (blk) =>
      /<p:spTgt\b/.test(blk) ? blk : '',
    )
    if (timing === prev) break
  }
  // a sequence left with nothing to run is not written, the main one included
  timing = timing.replace(/<p:seq\b[^>]*>[\s\S]*?<\/p:seq>/g, (seq) =>
    seq.includes('<p:par') ? seq : '',
  )
  slide.bodySuffix =
    slide.bodySuffix.slice(0, timingM.index) +
    timing +
    slide.bodySuffix.slice(timingM.index + timingM[0].length)
  return true
}

/** The objects a Play, Pause or Stop in the slide's timing names, whatever starts it. */
export function mediaCallSpids(slide: Slide): number[] {
  const timing = TIMING_RE.exec(slide.bodySuffix)?.[0] ?? ''
  const spids = [...timing.matchAll(/<p:cmd\b[\s\S]*?<\/p:cmd>/g)].map((c) =>
    Number(/<p:spTgt spid="(\d+)"/.exec(c[0])?.[1] ?? NaN),
  )
  return [...new Set(spids.filter(Number.isFinite))]
}

const LOCKED_PATH = 'pathEditMode="fixed"'

type PathOrigins = Map<string, Map<number, { x: number; y: number }>>

/** Where every object sits (its centre, EMU) on the slides that hold a locked motion path, by slide part. */
export function lockedPathOrigins(slides: readonly Slide[]): PathOrigins {
  const out: PathOrigins = new Map()
  for (const slide of slides) {
    if (!slide.bodySuffix.includes(LOCKED_PATH)) continue
    const at = new Map<number, { x: number; y: number }>()
    for (const [spid, target] of animTargets(slide)) at.set(spid, animTargetCentre(target))
    out.set(slide.path, at)
  }
  return out
}

/**
 * Effect Options > Origin > Locked: a path counts from where its object sits, so when
 * the object has moved since `before` the path is moved back by as much and stays put.
 */
export function holdLockedPaths(
  slides: readonly Slide[],
  before: PathOrigins,
  size: { cx: number; cy: number },
): void {
  if (before.size === 0 || size.cx <= 0 || size.cy <= 0) return
  for (const slide of slides) {
    const was = before.get(slide.path)
    if (!was || !slide.bodySuffix.includes(LOCKED_PATH)) continue
    const now = lockedPathOrigins([slide]).get(slide.path)!
    const next = slide.bodySuffix.replace(
      /<p:animMotion\b[^>]*>[\s\S]*?<\/p:animMotion>/g,
      (xml) => {
        const head = xml.slice(0, xml.indexOf('>'))
        const spid = Number(/<p:spTgt\b[^>]*\bspid="(\d+)"/.exec(xml)?.[1])
        const a = was.get(spid)
        const b = now.get(spid)
        if (!head.includes(LOCKED_PATH) || !a || !b) return xml
        const dx = (a.x - b.x) / size.cx
        const dy = (a.y - b.y) / size.cy
        // less than a path's five decimals hold: a member whose group was only redrawn around it
        if (Math.abs(dx) < 5e-6 && Math.abs(dy) < 5e-6) return xml
        return xml.replace(
          /\bpath="([^"]*)"/,
          (_m, path: string) => `path="${shiftMotionPath(path, dx, dy)}"`,
        )
      },
    )
    if (next === slide.bodySuffix) continue
    slide.bodySuffix = next
    slide.structureDirty = true
  }
}

/** Read the current slide's animation list. */
export function getSlideAnimations(slide: Slide): SlideAnimation[] {
  return readSlideTimingXml(slide.bodySuffix)
}

/** Innermost balanced <tag>…</tag> span containing the given index. */
function enclosingTagSpan(
  xml: string,
  at: number,
  tag: string,
): { start: number; end: number } | null {
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'g')
  const stack: number[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    if (m[0][1] !== '/') {
      if (!m[0].endsWith('/>')) stack.push(m.index)
    } else {
      const start = stack.pop()
      if (start === undefined) return null
      if (start <= at && at < re.lastIndex) return { start, end: re.lastIndex }
    }
  }
  return null
}

/** Nearest preceding open <tag> that is still open at `at` (self-closing and
    already-closed occurrences skipped; these tags do not self-nest). */
function wrappedBy(xml: string, at: number, tag: string): boolean {
  let from = at
  for (;;) {
    const open = xml.lastIndexOf(`<${tag}`, from)
    if (open < 0) return false
    const gt = xml.indexOf('>', open)
    if (gt < 0) return false
    if (xml[gt - 1] === '/') {
      from = open - 1
      continue
    }
    return xml.indexOf(`</${tag}>`, gt) > at
  }
}

/** Whether the spTgt at `at` is a trigger reference (wrapped by an open
    <p:cond>) rather than an effect/media target — an effect block's own
    already-closed delay cond (<p:cond delay="0"/> inside its cTn) must not
    count as a wrapper. */
function isTriggerRef(xml: string, at: number): boolean {
  return wrappedBy(xml, at, 'p:cond')
}

const MAX_TIMING_COLLAPSE_PASSES = 64

/**
 * Remove the effect blocks targeting the given cNvPr ids from the slide's
 * <p:timing>. Element removal must go through this or the timing keeps
 * dangling <p:spTgt spid> refs (PowerPoint flags the file). Byte surgery —
 * unmodeled effect parameters elsewhere survive (no rebuild):
 * - a trigger reference (<p:cond><p:tgtEl>) takes its whole interactiveSeq
 *   with it (the animations only ever ran off the removed trigger shape);
 * - an effect/media target removes the narrowest wrapper (video/audio/par)
 *   that does not contain surviving shapes' targets — when no such wrapper
 *   exists the ref is left in place rather than destroying other animations;
 * - matching <p:bldP> build refs go too; a timing left with no targets and
 *   no diagram builds is dropped entirely.
 */
export function pruneTimingForSpids(slide: Slide, spids: ReadonlySet<number>): boolean {
  if (!spids.size) return false
  const timing = /<p:timing>[\s\S]*?<\/p:timing>/.exec(slide.bodySuffix)?.[0]
  if (!timing || ![...spids].some((spid) => timing.includes(`spid="${spid}"`))) return false
  return cutFromTiming(slide, () => cutSpids(slide, timing, spids))
}

function cutSpids(slide: Slide, timing: string, spids: ReadonlySet<number>): boolean {
  let xml = timing
  let changed = false
  const spTgt = /<p:spTgt spid="(\d+)"/g
  let from = 0
  for (;;) {
    spTgt.lastIndex = from
    let removed = false
    let blockedAt = Infinity
    let hit: RegExpExecArray | null
    while ((hit = spTgt.exec(xml)) !== null) {
      if (!spids.has(Number(hit[1]))) continue
      const at = hit.index
      let span: { start: number; end: number } | null = null
      if (isTriggerRef(xml, at)) {
        const seq = enclosingTagSpan(xml, at, 'p:seq')
        if (seq) {
          const head = xml.slice(seq.start, seq.start + 400)
          if (head.includes('nodeType="interactiveSeq"')) span = seq
        }
      }
      if (!span) {
        const candidates = ['p:video', 'p:audio', 'p:par']
          .map((t) => enclosingTagSpan(xml, at, t))
          .filter((sp): sp is { start: number; end: number } => sp !== null)
          .sort((a, b) => a.end - a.start - (b.end - b.start))
        span =
          candidates.find(
            (sp) =>
              ![...xml.slice(sp.start, sp.end).matchAll(/<p:spTgt spid="(\d+)"/g)].some(
                (m) => !spids.has(Number(m[1])),
              ),
          ) ?? null
      }
      if (!span) {
        blockedAt = Math.min(blockedAt, at)
        continue
      }
      xml = xml.slice(0, span.start) + xml.slice(span.end)
      changed = true
      removed = true
      from = Math.min(span.start, blockedAt)
      break
    }
    if (!removed) break
  }
  for (const id of spids) {
    const re = new RegExp(
      `<p:bldP spid="${id}"[^>]*/>|<p:bldP spid="${id}"[^>]*>[\\s\\S]*?</p:bldP>`,
      'g',
    )
    if (re.test(xml)) {
      xml = xml.replace(re, '')
      changed = true
    }
  }
  if (!changed) return false
  xml = xml.replace(/<p:bldLst\s*\/>|<p:bldLst\s*>\s*<\/p:bldLst>/g, '')
  if (/<p:spTgt\b/.test(xml)) {
    for (let pass = 0; pass < MAX_TIMING_COLLAPSE_PASSES; pass++) {
      const prev = xml
      xml = xml.replace(/<p:par\b[^>]*>(?:(?!<p:par\b|<\/p:par>)[\s\S])*?<\/p:par>/g, (blk) =>
        /<p:spTgt\b/.test(blk) ? blk : '',
      )
      if (xml === prev) break
    }
  }
  slide.bodySuffix =
    /<p:spTgt\b/.test(xml) || /<p:bldDgm\b/.test(xml)
      ? slide.bodySuffix.replace(timing, () => xml)
      : slide.bodySuffix.replace(timing, '')
  return true
}

/** Every cNvPr id inside an element's XML fragment (group children included). */
export function cNvPrIdsInXml(xml: string): Set<number> {
  const out = new Set<number>()
  for (const m of xml.matchAll(/<p:cNvPr\b[^>]*?\bid=["'](\d+)["']/g)) out.add(Number(m[1]))
  return out
}
