/**
 * Pure logic for animation playback — step grouping + per-shape visual state at any moment.
 *
 * A step = the effects advanced together by one trigger (a click, or by itself on page entry). It
 * plays in blocks, as PowerPoint has it: On Click opens a step, After Previous a block that starts
 * once everything before it in the step is over, and With Previous joins the block. A delay counts
 * from the start of the block. If the first effect is not On Click, step 0 is marked auto and plays
 * when the page is entered.
 *
 * An effect plays from the behaviours PowerPoint has for it (@genoffice/pptx-engine/anim-behaviors),
 * which the show/preview layer draws on a Group wrapped around the Konva node.
 */
import {
  animFrameAt,
  effectProgram,
  parRepeat,
  type AnimEffectProgram,
  type AnimRepeat,
  type AnimFrame,
} from '@genoffice/pptx-engine/anim-behaviors'
import { animClassOf, type AnimClass } from '@genoffice/pptx-engine/anim-presets'
import type { AnimEffectKind, AnimTextVariant, AnimationItem } from '../shared/ipc'

export { animClassOf }

export interface TimedAnim {
  item: AnimationItem
  /** Start/end within the step (ms) */
  startMs: number
  endMs: number
  /** What the effect plays over, once: its text build included */
  passMs: number
  /** Auto-reverse: every pass runs back again */
  back?: true
  /** Timing > Repeat: how often the passes are played */
  repeat?: AnimRepeat
  /** The body of the shape plays every pass alone first, and its text begins only then (ms after the start) */
  textLeadMs?: number
}

/** When the steps of a page began (performance.now; none for a step landed on already played), and the time now */
export interface AnimClock {
  now: number
  starts: ReadonlyArray<number | undefined>
}

/** An effect that goes on after its step is over: until the next click starts something, or for good. */
export function repeatsOn(
  repeat: AnimRepeat | undefined,
  stepIndex: number,
  played: number,
  playing: boolean,
): boolean {
  if (repeat === 'forever') return true
  return (
    repeat === 'untilNext' && !(played > stepIndex + 1 || (played === stepIndex + 1 && playing))
  )
}

/** Whether some effect of the steps done is still repeating: the page then moves with no step running. */
export function hasLiveRepeat(
  steps: AnimStep[],
  played: number,
  playing: boolean,
  starts: AnimClock['starts'],
): boolean {
  return steps.some(
    (step, si) =>
      si < played &&
      starts[si] != null &&
      step.items.some((t) => repeatsOn(t.repeat, si, played, playing)),
  )
}

export interface AnimStep {
  /** true = auto-plays on page entry (when the first animation is withPrev/afterPrev) */
  auto: boolean
  items: TimedAnim[]
  totalMs: number
  /** When its last effect is over, a film or a sound still playing left out */
  effectsMs: number
}

/** Gallery entry an item belongs to: a top wipe is the "Wipe Down" entry. */
export function animGalleryKind(item: Pick<AnimationItem, 'effect' | 'direction'>): AnimEffectKind {
  return item.effect === 'wipe' && item.direction === 'top' ? 'wipeDown' : item.effect
}

/** What a gallery entry writes: wipeDown is wipe with direction top (same preset bytes). */
export function animGalleryItem(kind: AnimEffectKind): Pick<AnimationItem, 'effect' | 'direction'> {
  return kind === 'wipeDown' ? { effect: 'wipe', direction: 'top' } : { effect: kind }
}

export type MediaCommandKind = 'mediaPlay' | 'mediaPause' | 'mediaStop'

/** One media command reached by the playback cursor (in fire order): a media call, or the sound an effect starts with. */
export type MediaCommand =
  | { sourceId: string; effect: MediaCommandKind }
  | { sourceId: string; effect: 'sound'; sound: string }

/**
 * Media commands fired so far: every media item of the played steps, plus those of the
 * current step whose start has been reached. Media items take part in step grouping
 * (a click-sequence video consumes a click like in PowerPoint) but have no visual state.
 */
export function computeMediaCommands(
  steps: AnimStep[],
  played: number,
  activeMs: number | null,
): MediaCommand[] {
  const out: MediaCommand[] = []
  steps.forEach((step, si) => {
    if (si > played || (si === played && activeMs == null)) return
    const items = si < played ? step.items : step.items.filter((t) => activeMs! > t.startMs)
    for (const t of [...items].sort((a, b) => a.startMs - b.startMs)) {
      if (t.item.sound)
        out.push({ sourceId: t.item.sourceId, effect: 'sound', sound: t.item.sound })
      if (animClassOf(t.item.effect) === 'media') {
        out.push({ sourceId: t.item.sourceId, effect: t.item.effect as MediaCommandKind })
      }
    }
  })
  return out
}

/** Group the animation list into playback steps (same grouping rules the engine uses when writing <p:timing>). */
export function buildSteps(items: AnimationItem[]): AnimStep[] {
  // an effect on a trigger waits for a click on that object, outside the slide's own steps
  return groupSteps(items.filter((it) => it.triggerId == null))
}

/** Where the slide's own sequence stands: steps done, when the running one began, and when each done one did. */
export interface StepCursor {
  played: number
  startedAt: number | null
  starts: Array<number | undefined>
}

/** The running step over: the next is up, and this one is on record as begun when it did. */
export function stepDone<S extends StepCursor>(s: S): S {
  if (s.startedAt == null) return s
  const starts = s.starts.slice()
  starts[s.played] = s.startedAt
  return { ...s, played: s.played + 1, startedAt: null, starts }
}

/** A step that played to its end: only the run it was timed for ends, not one a press has started since. */
export function stepEnded<S extends StepCursor>(
  s: S,
  run: Pick<StepCursor, 'played' | 'startedAt'>,
): S {
  return s.played === run.played && s.startedAt === run.startedAt ? stepDone(s) : s
}

/** Trigger steps that played to their end, each only if its sequence still stands on that run. */
export function triggerStepsEnded(
  cursors: Record<string, TriggerCursor>,
  ended: Array<[string, TriggerCursor]>,
): Record<string, TriggerCursor> {
  const out = { ...cursors }
  for (const [id, run] of ended) {
    const cur = cursors[id]
    if (cur?.played === run.played && cur.startedAt === run.startedAt) {
      out[id] = { played: run.played + 1, startedAt: null }
    }
  }
  return out
}

/**
 * One press in the show, as PowerPoint takes it: the step playing jumps to its end and the next
 * one starts. Cutting the effects of the last step short is all the press does. Null when there
 * was nothing left to play either, or only a film played on: the show moves on.
 */
export function advanceSteps<S extends StepCursor>(
  s: S,
  steps: readonly AnimStep[],
  now: number,
): S | null {
  const done = stepDone(s)
  if (done.played < steps.length) return { ...done, startedAt: now }
  const cut = s.startedAt != null && now - s.startedAt < (steps[s.played]?.effectsMs ?? 0)
  return cut ? done : null
}

/**
 * One press back: the step playing is undone, or else the last one played, the one that began
 * by itself included. Null with nothing to undo: the show goes back a slide.
 */
export function retreatSteps<S extends StepCursor>(s: S): S | null {
  if (s.startedAt != null) return { ...s, startedAt: null }
  if (s.played === 0) return null
  const played = s.played - 1
  return { ...s, played, starts: s.starts.slice(0, played) }
}

/** Steps of each trigger object's own sequence, by that object's id. */
export function buildTriggerSteps(items: AnimationItem[]): Map<string, AnimStep[]> {
  const byTrigger = new Map<string, AnimationItem[]>()
  for (const it of items) {
    if (it.triggerId == null || animClassOf(it.effect) === 'media') continue
    byTrigger.set(it.triggerId, [...(byTrigger.get(it.triggerId) ?? []), it])
  }
  return new Map([...byTrigger].map(([id, list]) => [id, groupSteps(list)]))
}

/** Where a trigger's sequence stands: steps done, and when the running one began. */
export interface TriggerCursor {
  played: number
  startedAt: number | null
}

/**
 * A click on a trigger object plays its sequence's next step, the one playing
 * jumping to its end; past the last step the sequence starts over, as PowerPoint replays it.
 */
export function fireTrigger(
  steps: AnimStep[],
  cur: TriggerCursor | undefined,
  now: number,
): TriggerCursor {
  if (!cur) return { played: 0, startedAt: now }
  if (cur.startedAt != null) {
    const played = cur.played + 1
    return { played, startedAt: played < steps.length ? now : null }
  }
  return { played: cur.played < steps.length ? cur.played : 0, startedAt: now }
}

/** A trigger sequence's place as the presenter tells the audience window: steps done, one running or not. */
export type TriggerSync = Record<string, { played: number; playing: boolean }>

export function triggerSyncOf(cursors: Record<string, TriggerCursor>): TriggerSync {
  return Object.fromEntries(
    Object.entries(cursors).map(([id, c]) => [
      id,
      { played: c.played, playing: c.startedAt != null },
    ]),
  )
}

/**
 * The sounds the trigger steps have reached at `now`, each under a key of its own for this
 * run of its step: a sequence played again sounds again, a frame drawn again does not. A
 * step of `before` that has ended since, on its own or cut short by a click, has reached
 * all of its sounds, whatever frame saw it last.
 */
export function triggerSoundsAt(
  triggers: Map<string, AnimStep[]>,
  cursors: Record<string, TriggerCursor>,
  now: number,
  before: Record<string, TriggerCursor> = {},
): Array<{ key: string; sound: string }> {
  const out: Array<{ key: string; sound: string }> = []
  const reached = (id: string, run: TriggerCursor, at: number): void => {
    triggers.get(id)?.[run.played]?.items.forEach((t, i) => {
      if (t.item.sound && at > t.startMs) {
        out.push({ key: [id, run.played, i, run.startedAt].join(SEP), sound: t.item.sound })
      }
    })
  }
  for (const [id, was] of Object.entries(before)) {
    const cur = cursors[id]
    if (was.startedAt != null && cur?.played === was.played + 1) {
      reached(id, was, Infinity)
    }
  }
  for (const [id, cur] of Object.entries(cursors)) {
    if (cur.startedAt != null) reached(id, cur, now - cur.startedAt)
  }
  return out
}

/** The audience window's cursors for a synced state: a running step plays from its start. */
export function triggerCursorsOf(sync: TriggerSync, now: number): Record<string, TriggerCursor> {
  return Object.fromEntries(
    Object.entries(sync).map(([id, s]) => [
      id,
      { played: s.played, startedAt: s.playing ? now : null },
    ]),
  )
}

/**
 * Node states with the trigger sequences on top of the slide's own: a
 * sequence nobody has clicked yet only hides what it will bring in.
 */
export function withTriggerStates(
  base: Map<string, NodeAnimState>,
  triggers: Map<string, AnimStep[]>,
  cursors: Record<string, TriggerCursor>,
  now: number,
): Map<string, NodeAnimState> {
  if (triggers.size === 0) return base
  const out = new Map(base)
  for (const [id, steps] of triggers) {
    const cur = cursors[id]
    const states = computeNodeStates(
      steps,
      cur?.played ?? 0,
      cur?.startedAt != null ? now - cur.startedAt : null,
    )
    for (const [key, st] of states) if (cur || !out.has(key)) out.set(key, st)
  }
  return out
}

function groupSteps(items: AnimationItem[]): AnimStep[] {
  const steps: AnimStep[] = []
  /** Where the block starts in its step, and when everything so far in the step is over */
  let blockMs = 0
  let overMs = 0
  for (const it of items) {
    if (it.trigger === 'onClick' || steps.length === 0) {
      steps.push({ auto: it.trigger !== 'onClick', items: [], totalMs: 0, effectsMs: 0 })
      blockMs = 0
      overMs = 0
    } else if (it.trigger === 'afterPrev') blockMs = overMs
    const timed = timedAt(it, blockMs + Math.max(0, it.delayMs))
    const step = steps[steps.length - 1]!
    step.items.push(timed)
    step.totalMs = Math.max(step.totalMs, timed.endMs)
    if (animClassOf(it.effect) !== 'media') step.effectsMs = Math.max(step.effectsMs, timed.endMs)
    // what follows waits as long as PowerPoint counts for the effect, which for a text built in
    // several paragraphs is not to its last word
    const waitMs = timed.textLeadMs == null ? it.spanMs : undefined
    overMs = Math.max(overMs, waitMs == null ? timed.endMs : timed.startMs + waitMs)
  }
  return steps
}

function timedAt(it: AnimationItem, startMs: number): TimedAnim {
  const program = effectProgram(it)
  const repeat = (it.presetXml && parRepeat(it.presetXml)) || undefined
  // a counted repeat holds what follows it until its last pass; an open-ended one, for one pass
  const times = (typeof repeat === 'number' ? repeat : 1) * (program?.back ? 2 : 1)
  // a film or a sound goes on for as long as the file gives it
  const ownMs = Math.max(1, program ? it.durationMs : (it.spanMs ?? it.durationMs))
  const passMs = ownMs + buildTailMs(it)
  const build = buildOf(it)
  // PowerPoint plays a filled shape through first, and waits the delay out again before the text
  const textLeadMs =
    build && bodyFirst(it, build) ? ownMs * times + Math.max(0, it.delayMs) : undefined
  return {
    item: it,
    startMs,
    endMs: startMs + (textLeadMs ?? 0) + passMs * times,
    passMs,
    ...(program?.back ? { back: true as const } : {}),
    ...(repeat ? { repeat } : {}),
    ...(textLeadMs != null ? { textLeadMs } : {}),
  }
}

type ProgramBuild = NonNullable<AnimEffectProgram['build']>

/**
 * A built effect on a whole shape that draws a fill or a line plays that body first,
 * alone; the text follows. With no wait between the pieces they start with the body.
 */
function bodyFirst(item: AnimationItem, build: ProgramBuild): boolean {
  return !!item.buildBody && item.paragraph == null && build.stepMs > 0
}

/** The build an effect plays its target's text in, when there is more to it than one piece at the start. */
function buildOf(item: AnimationItem): ProgramBuild | undefined {
  const units = item.buildUnits ?? 0
  if (units < 1) return undefined
  const build = effectProgram(item)?.build
  return build && (units > 1 || build.stepMs === 0 || bodyFirst(item, build)) ? build : undefined
}

/** An effect's own time for a time it plays at: a program is run at the length its file had. */
const programMsPer = (item: AnimationItem, program: AnimEffectProgram): number =>
  program.durMs / Math.max(1, item.durationMs)

/** How much longer than its own length a built effect runs: the wait before its last piece starts. */
function buildTailMs(item: AnimationItem): number {
  const build = buildOf(item)
  if (!build) return 0
  const perMs = programMsPer(item, effectProgram(item)!) || 1
  return ((item.buildSteps ?? item.buildUnits! - 1) * build.stepMs) / perMs
}

// NUL never appears in sourceId, so use it as the paragraph-key separator
const SEP = '\u0000'

/** The part of a shape a state is of: a paragraph of its text (its number), or its background. */
export type StatePart = number | 'background'

/**
 * Key of the state Map: whole-shape animation = sourceId; one on a part of it =
 * sourceId + SEP + the part, so that the paragraphs of a shape and its background
 * enter/exit independently without overwriting each other.
 */
export function animStateKey(sourceId: string, part?: StatePart): string {
  return part == null ? sourceId : `${sourceId}${SEP}${part}`
}

/** The states an effect drives: its target's, or each shape's of the diagram part it plays on. */
const stateKeysOf = (item: AnimationItem): string[] =>
  item.partIds ?? [animStateKey(item.sourceId, item.background ? 'background' : item.paragraph)]

/** Key of a part -> { sourceId, part }; returns null for whole-shape keys. */
export function parsePartStateKey(key: string): { sourceId: string; part: StatePart } | null {
  const at = key.indexOf(SEP)
  if (at < 0) return null
  const part = key.slice(at + 1)
  return { sourceId: key.slice(0, at), part: part === 'background' ? part : Number(part) }
}

/** Visual state of a node at a given moment (defaults = displayed normally). */
export interface NodeAnimState {
  hidden: boolean
  /**
   * Effects in force, each at its moment. Their formulas need the target's own box, so the
   * drawing layer turns them into the fields below (resolveAnimState). An emphasis stays in
   * the list once done: it holds its last frame.
   */
  fx?: AnimFx[]
  opacity: number
  scaleX: number
  scaleY: number
  rotationDeg: number
  /** Extra offset (px, canvas coordinates) */
  dx: number
  dy: number
  /** Offset of the content under its reveal filter, which itself stays with dx/dy (px) */
  innerDx?: number
  innerDy?: number
  masks?: AnimFrame['masks']
  /** Colour changes per part of the target, in the order their effects ran; scheme colours already looked up */
  colors?: Partial<Record<'fill' | 'stroke' | 'text', AnimTint[]>>
  /** The text's font style and size as the effects in force leave them */
  text?: NonNullable<AnimFrame['text']>
  /** Slant about the centre, as a tangent: the top edge leans right for a negative value */
  shearX?: number
  /** The target's text laid out again in the styles its effects pass through */
  textVariants?: AnimTextVariant[]
}

export interface AnimFx {
  program: AnimEffectProgram
  /** Where the effect is, in the program's own time */
  ms: number
  schemeColors?: Record<string, string>
  textVariants?: AnimTextVariant[]
  /** The text is played piece by piece, and `ms` is the body's alone */
  build?: {
    unit: 'letter' | 'word'
    stepMs: number
    backwards: boolean
    /** Where the first piece is: not begun at 0, and on past the effect's length for the pieces after it */
    ms: number
    cls: AnimClass
  }
}

/** The pieces a state's effects are played on one by one; undefined when it is played whole. */
export function buildUnitOf(st: NodeAnimState | undefined): 'letter' | 'word' | undefined {
  return st?.fx?.find((f) => f.build)?.build?.unit
}

/** The state with every built effect run whole, at the time `msOf` gives it. */
function wholeAt(st: NodeAnimState, msOf: (f: BuiltFx) => number): NodeAnimState {
  if (!st.fx?.some(isBuilt)) return st
  let hidden = st.hidden
  const fx = st.fx.flatMap((f) => {
    if (!isBuilt(f)) return [f]
    const { durMs } = f.program
    const { cls } = f.build
    const ms = msOf(f)
    if (cls === 'entrance' && ms <= 0) hidden = true
    if (cls === 'exit' && ms >= durMs) hidden = true
    // an entrance that is through is simply there; an emphasis holds its last frame
    const plays = ms > 0 && (ms < durMs || cls === 'emphasis' || cls === 'path')
    return plays ? [{ ...f, build: undefined, ms: Math.min(ms, durMs) }] : []
  })
  return { ...st, hidden, fx }
}

type BuiltFx = AnimFx & { build: NonNullable<AnimFx['build']> }
const isBuilt = (f: AnimFx): f is BuiltFx => !!f.build

/**
 * The state of piece `index` of `count` of a target whose effects are built by letter or
 * word: each built effect is that many steps behind for it. A piece an entrance has not
 * reached is hidden, and one an exit has finished with is gone. `at` is the interval the
 * piece starts at and the last piece's, when they are not one per piece (buildSlots).
 */
export function pieceAnimState(
  st: NodeAnimState,
  index: number,
  count: number,
  at?: { slot: number; last: number },
): NodeAnimState {
  const { slot, last } = at ?? { slot: index, last: count - 1 }
  return wholeAt(st, ({ build: b }) => b.ms - (b.backwards ? last - slot : slot) * b.stepMs)
}

/** A state as the target's own body shows it, its text being played apart. */
export const unbuiltAnimState = (st: NodeAnimState): NodeAnimState => wholeAt(st, (f) => f.ms)

export interface AnimTint {
  hsl?: [number, number, number]
  to?: { rgb: string; t: number }
}

/** A state with its behaviour-driven effects worked out for a target box (slide px). */
export function resolveAnimState(
  st: NodeAnimState,
  box: { x: number; y: number; w: number; h: number },
  canvasW: number,
  canvasH: number,
): NodeAnimState {
  if (!st.fx?.length) return st
  const out: NodeAnimState = { ...st, fx: undefined }
  const rel = {
    x: (box.x + box.w / 2) / canvasW,
    y: (box.y + box.h / 2) / canvasH,
    w: box.w / canvasW,
    h: box.h / canvasH,
  }
  for (const f of st.fx) {
    const frame = animFrameAt(f.program, f.ms, rel)
    out.dx += frame.dx * canvasW
    out.dy += frame.dy * canvasH
    out.innerDx = (out.innerDx ?? 0) + frame.innerDx * canvasW
    out.innerDy = (out.innerDy ?? 0) + frame.innerDy * canvasH
    out.scaleX *= frame.scaleX
    out.scaleY *= frame.scaleY
    out.rotationDeg += frame.rotationDeg
    if (frame.shearX) out.shearX = (out.shearX ?? 0) + frame.shearX
    out.opacity *= frame.opacity
    if (frame.text && f.textVariants) {
      out.textVariants = [...(out.textVariants ?? []), ...f.textVariants]
    }
    // a stepped visibility (Flash Once) hides the target part of the way through
    if (frame.visible === false) out.hidden = true
    if (frame.text) {
      const size = (out.text?.size ?? 1) * (frame.text.size ?? 1)
      const { size: _own, ...style } = frame.text
      const { size: _before, ...earlier } = out.text ?? {}
      out.text = { ...earlier, ...style, ...(size !== 1 ? { size } : {}) }
    }
    if (frame.masks.length) out.masks = [...(out.masks ?? []), ...frame.masks]
    for (const [part, change] of Object.entries(frame.colors)) {
      const tint: AnimTint = { ...(change.hsl ? { hsl: change.hsl } : {}) }
      if (change.to) {
        const c = change.to.color
        const rgb = 'rgb' in c ? c.rgb : f.schemeColors?.[c.scheme]
        if (rgb) tint.to = { rgb, t: change.to.t }
      }
      // a later colour effect works on what the earlier ones left
      const earlier = out.colors?.[part as keyof NonNullable<NodeAnimState['colors']>] ?? []
      out.colors = { ...out.colors, [part]: [...earlier, tint] }
    }
  }
  return out
}

/** Transform Group props driven by st (scale/rotation around (cx,cy) + offset/opacity). */
export function animGroupProps(st: NodeAnimState, cx: number, cy: number) {
  // content that moves under a reveal filter is shifted inside the group; without one it is all one move
  const inner = st.masks?.length ? 0 : 1
  return {
    x: cx + st.dx + inner * (st.innerDx ?? 0),
    y: cy + st.dy + inner * (st.innerDy ?? 0),
    offsetX: cx,
    offsetY: cy,
    scaleX: st.scaleX,
    scaleY: st.scaleY,
    rotation: st.rotationDeg,
    skewX: st.shearX ?? 0,
    opacity: st.opacity,
    listening: false as const,
  }
}

const NORMAL: NodeAnimState = {
  hidden: false,
  opacity: 1,
  scaleX: 1,
  scaleY: 1,
  rotationDeg: 0,
  dx: 0,
  dy: 0,
}

/**
 * The time within its pass of what is played over and over, `ms` after it began. A count with a
 * fraction comes to rest part way through its last pass; any other is over, null, after it.
 */
function passTime(
  ms: number,
  passMs: number,
  { back, repeat }: Pick<TimedAnim, 'back' | 'repeat'>,
): number | null {
  const cycleMs = passMs * (back ? 2 : 1)
  const times = typeof repeat === 'number' ? repeat : 1
  const open = repeat != null && typeof repeat !== 'number' && Number.isFinite(ms)
  const done = open ? ms / cycleMs : Math.min(times, ms / cycleMs)
  const part = done - Math.floor(done)
  if (!open && done === times && part === 0) return null
  const at = part * cycleMs
  return at > passMs ? cycleMs - at : at
}

/** Puts an effect on the state of its target, `since` ms after it started (Infinity once its step is over). */
function applyEffect(st: NodeAnimState, t: TimedAnim, since: number): void {
  const { item } = t
  const program = effectProgram(item)
  const cls = animClassOf(item.effect)
  if (!program) return
  const perMs = programMsPer(item, program)
  const body = passTime(since, t.textLeadMs == null ? t.passMs : Math.max(1, item.durationMs), t)
  const text =
    t.textLeadMs == null
      ? body
      : since <= t.textLeadMs
        ? 0
        : passTime(since - t.textLeadMs, t.passMs, t)
  const over = body == null && text == null
  // what the effects before it left goes with a new entrance, and with the object once it is gone
  if (cls === 'entrance' || (cls === 'exit' && over)) st.fx = undefined
  st.hidden = cls === 'exit' && over
  // settled: an entrance is simply there and an exit gone; an emphasis or a path holds its last
  // frame, which for one that ran back is where it began
  if (over && (cls === 'entrance' || cls === 'exit' || t.back)) return
  const endMs = t.back ? 0 : program.durMs
  const build = buildOf(item)
  st.fx = [
    ...(st.fx ?? []),
    {
      program,
      ms: body == null ? endMs : Math.min(program.durMs, body * perMs),
      ...(item.schemeColors ? { schemeColors: item.schemeColors } : {}),
      ...(item.textVariants ? { textVariants: item.textVariants } : {}),
      ...(build
        ? { build: { ...build, cls, ms: text == null ? (t.back ? 0 : Infinity) : text * perMs } }
        : {}),
    },
  ]
}

/**
 * Compute the state of every animated node when "played steps are done and the current step
 * has been running for activeMs". activeMs=null means no step is playing (resting state
 * after the played steps). Returns Map<animStateKey, NodeAnimState>; targets without
 * animations are not in the Map (displayed normally).
 */
export function computeNodeStates(
  steps: AnimStep[],
  played: number,
  activeMs: number | null,
  /** Without one an effect that repeats past its step rests once the step is done */
  clock?: AnimClock,
): Map<string, NodeAnimState> {
  const states = new Map<string, NodeAnimState>()
  // Initial visibility: if the target's (shape or a part of it) first animation is an entrance, start hidden until it plays
  for (const step of steps) {
    for (const { item } of step.items) {
      if (animClassOf(item.effect) === 'media') continue
      for (const id of stateKeysOf(item)) {
        if (!states.has(id)) {
          states.set(id, { ...NORMAL, hidden: animClassOf(item.effect) === 'entrance' })
        }
      }
    }
  }

  steps.forEach((step, si) => {
    if (si > played || (si === played && activeMs == null)) return
    for (const t of step.items) {
      if (animClassOf(t.item.effect) === 'media') continue
      let since = si < played ? Infinity : activeMs! - t.startMs
      const began = clock?.starts[si]
      if (si < played && began != null && repeatsOn(t.repeat, si, played, activeMs != null)) {
        since = clock!.now - began - t.startMs
      }
      if (since <= 0) continue
      for (const id of stateKeysOf(t.item)) applyEffect(states.get(id)!, t, since)
    }
  })
  return states
}

interface HitBox {
  x: number
  y: number
  w: number
  h: number
  rotationDeg?: number
  flipH?: boolean
  flipV?: boolean
}

interface HitNode {
  sourceId: string
  box: HitBox
  type: string
  children?: HitNode[]
}

/**
 * The trigger a click at a point (slide-model px) fires: the topmost object
 * shown there, when it is one, or a group that is one. An object over a
 * trigger takes the click instead; one not yet brought in is not there.
 * A member of a group is never one: PowerPoint does not fire a trigger from it.
 */
export function hitTrigger(
  nodes: HitNode[],
  x: number,
  y: number,
  triggerIds: ReadonlySet<string>,
  states: ReadonlyMap<string, { hidden: boolean }>,
): string | null {
  return topmostAt(nodes, x, y, triggerIds, states) ?? null
}

/** A point of the space a box lies in, in the box's own unturned and unflipped frame */
function intoBox(box: HitBox, x: number, y: number): [number, number] {
  if (!box.rotationDeg && !box.flipH && !box.flipV) return [x, y]
  const t = ((box.rotationDeg ?? 0) * Math.PI) / 180
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const ux = (x - cx) * Math.cos(t) + (y - cy) * Math.sin(t)
  const uy = (y - cy) * Math.cos(t) - (x - cx) * Math.sin(t)
  return [cx + (box.flipH ? -ux : ux), cy + (box.flipV ? -uy : uy)]
}

/** undefined when nothing is shown at the point */
function topmostAt(
  nodes: HitNode[],
  x: number,
  y: number,
  triggerIds: ReadonlySet<string>,
  states: ReadonlyMap<string, { hidden: boolean }>,
  inGroup = false,
): string | null | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!
    const { box } = n
    const [px, py] = intoBox(box, x, y)
    if (px < box.x || py < box.y || px > box.x + box.w || py > box.y + box.h) continue
    if (states.get(n.sourceId)?.hidden) continue
    if (!inGroup && triggerIds.has(n.sourceId)) return n.sourceId
    if (n.type !== 'group') return null
    // the empty part of a group's box lets the click through
    const inner = topmostAt(n.children ?? [], px - box.x, py - box.y, triggerIds, states, true)
    if (inner !== undefined) return inner
  }
  return undefined
}
