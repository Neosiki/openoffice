/**
 * Brings what another deck has differently over to this one: the objects of a slide or parts of
 * them, and what is around them. `collectSlideTake` reads the other deck into plain data;
 * `applySlideTake` writes it on the slide. What this deck has and the other does not know of stays.
 */
import { addMissingComments, commentPieceOf, type CommentPiece } from './comments'
import { retargetRelationshipTarget } from './chart-insert'
import { childSpans } from './compare-xml'
import {
  layoutName,
  masterShapesHidden,
  pairSlideObjects,
  slideBackground,
  slideTail,
  type ChangePart,
  type SlideAspect,
} from './deck-compare'
import {
  clipboardItemFor,
  copySlide,
  getSlideHidden,
  landSlidePieces,
  materializeSlide,
  patchedElementXml,
  setSlideBgGraphicsHidden,
  setSlideHidden,
  type ElementClipboardItem,
  type OpenedPptx,
} from './index'
import { pruneTimingForSpids } from './animation'
import { deleteElement } from './insert'
import { getSlideNotes, setSlideNotes } from './notes'
import { cleanupDeletedElementResources } from './resource-cleanup'
import { listLayouts, type SlideBundle } from './slide-transfer'
import type { Slide, SlideElement } from './types'
import { creationIdXml } from './xml-utils'
import { resolveTarget } from './zip'

/** What is asked for on one slide; `objects` by their places in the comparison */
export interface SlidePicks {
  objects?: ReadonlyArray<{ mine?: number; other?: number; parts?: readonly ChangePart[] }>
  aspects?: readonly SlideAspect[]
}

export interface SlideTake {
  /** cNvPr ids of the other deck's objects, and of their counterparts here */
  ids: Array<[other: string, mine: string]>
  objects: Array<{
    piece: ElementClipboardItem
    /** The place here of the object it goes into; without it the object is new */
    into?: number
    parts?: ChangePart[]
    /** cNvPr ids of the objects under it there, the nearest first */
    under?: string[]
  }>
  /** Places here */
  removed: number[]
  /** cNvPr ids there from the bottom up */
  order?: string[]
  background?: { piece: ElementClipboardItem | null; shapesHidden: boolean }
  transition?: ElementClipboardItem | null
  animation?: ElementClipboardItem | null
  hidden?: boolean
  layout?: string
  notes?: string
  comments?: CommentPiece
}

const NO_PIECE = { xml: '', rels: [] }

/** Takes a link off what it is on */
const withoutLink = (xml: string, rid: string): string =>
  xml.replace(
    new RegExp(`<(a:hlink\\w+)\\b[^>]*\\sr:id="${rid}"[^>]*(?:/>|>[\\s\\S]*?</\\1>)`, 'g'),
    '',
  )

/** A slide only the other deck has, to be pasted here; `slidePath` as in collectSlideTake. */
export function collectNewSlide(
  other: OpenedPptx,
  index: number,
  slidePath: (otherPath: string) => string | undefined,
): { bundle: SlideBundle; notes: string } | null {
  const lost: string[] = []
  const bundle = copySlide(other, index, (path, rid) => {
    const to = slidePath(path)
    if (!to) lost.push(rid)
    return to
  })
  if (!bundle) return null
  return {
    bundle: { ...bundle, slideXml: lost.reduce(withoutLink, bundle.slideXml) },
    notes: getSlideNotes(other.archive, other.deck.slides[index]!.path),
  }
}

/**
 * Reads what was picked from the other deck. `slidePath` names the slide here that a slide of the
 * other deck belongs to; a link to one without a counterpart has nowhere to go and is left out.
 */
export function collectSlideTake(
  mine: { opened: OpenedPptx; index: number },
  other: { opened: OpenedPptx; index: number },
  picks: SlidePicks,
  slidePath: (otherPath: string) => string | undefined,
): SlideTake | null {
  const slide = other.opened.deck.slides[other.index]
  const target = mine.opened.deck.slides[mine.index]
  if (!slide || !target) return null
  const pairs = pairSlideObjects(target, slide)
  const piece = (xml: string): ElementClipboardItem => {
    if (!xml) return NO_PIECE
    const item = clipboardItemFor(other.opened, slide, xml)
    let kept = item.xml
    const rels = item.rels.flatMap((rel) => {
      if (rel.external || !rel.type.endsWith('/slide')) return [rel]
      const to = slidePath(rel.target)
      if (to) return [{ ...rel, target: to }]
      kept = withoutLink(kept, rel.rid)
      return []
    })
    return { ...item, xml: kept, rels }
  }
  const take: SlideTake = {
    ids: [...pairs.ids],
    objects: [],
    removed: [],
  }
  for (const pick of picks.objects ?? []) {
    if (pick.other === undefined) {
      if (pick.mine !== undefined) take.removed.push(pick.mine)
      continue
    }
    const there = pairs.other[pick.other]
    if (!there) return null
    take.objects.push({
      piece: piece(there.xml),
      ...(pick.mine === undefined
        ? {
            under: pairs.other
              .slice(0, pick.other)
              .reverse()
              .map((o) => o.id),
          }
        : { into: pick.mine }),
      ...(pick.parts ? { parts: [...pick.parts] } : {}),
    })
  }
  const tail = slideTail(slide.bodySuffix)
  for (const aspect of picks.aspects ?? []) {
    if (aspect === 'order') take.order = pairs.other.map((o) => o.id)
    if (aspect === 'background') {
      const xml = slideBackground(slide)
      take.background = {
        piece: xml ? piece(xml) : null,
        shapesHidden: masterShapesHidden(slide),
      }
    }
    if (aspect === 'transition') take.transition = tail.transition ? piece(tail.transition) : null
    if (aspect === 'animation') take.animation = tail.timing ? piece(tail.timing) : null
    if (aspect === 'hidden') take.hidden = getSlideHidden(slide)
    if (aspect === 'layout') take.layout = layoutName(other.opened.archive, slide)
    if (aspect === 'notes') take.notes = getSlideNotes(other.opened.archive, slide.path)
    if (aspect === 'comments') take.comments = commentPieceOf(other.opened.archive, slide.path)
  }
  return take
}

// ── One object from two ─────────────────────────────────────────────────

/** Which children of an object say what */
const HOLDS: Partial<Record<ChangePart, RegExp>> = {
  text: /^p:txBody$/,
  picture: /^p:blipFill$/,
  content: /^a:graphic$/,
  info: /^p:nv\w+Pr$/,
}

/** The order the schema has them in */
const ORDER = [
  /^p:nv\w+Pr$/,
  /^p:blipFill$/,
  /^p:spPr$/,
  /^p:xfrm$/,
  /^a:graphic$/,
  /^p:style$/,
  /^p:txBody$/,
  /^p:extLst$/,
]
const rank = (name: string): number => {
  const at = ORDER.findIndex((re) => re.test(name))
  return at < 0 ? ORDER.length : at
}

interface Pieces {
  open: string
  close: string
  of: Map<string, string>
}

function piecesOf(xml: string): Pieces | null {
  const spans = childSpans(xml)
  return (
    spans && {
      open: xml.slice(0, spans.inner),
      close: xml.slice(spans.close),
      of: new Map(spans.children.map((c) => [c.name, xml.slice(c.start, c.end)])),
    }
  )
}

/** The frame in the properties of a shape, and those without it */
function splitProps(props: string | undefined): { open: string; frame: string; rest: string } {
  const spans = props ? childSpans(props) : null
  if (!props || !spans)
    return { open: props?.replace(/\s*\/>$/, '>') ?? '<p:spPr>', frame: '', rest: '' }
  const frame = spans.children.find((c) => c.name === 'a:xfrm')
  return {
    open: props.slice(0, spans.inner),
    frame: frame ? props.slice(frame.start, frame.end) : '',
    rest: props.slice(frame ? frame.end : spans.inner, spans.close),
  }
}

/** The object of this deck with the picked parts as the other has them; null when they do not fit together. */
export function withParts(
  mine: string,
  other: string,
  parts: readonly ChangePart[],
): string | null {
  const [a, b] = [piecesOf(mine), piecesOf(other)]
  if (!a || !b || a.open.match(/^<[^\s>]+/)?.[0] !== b.open.match(/^<[^\s>]+/)?.[0]) return null
  const out = new Map(a.of)
  const put = (name: string, xml: string | undefined): void => {
    if (xml) out.set(name, xml)
    else out.delete(name)
  }
  for (const part of parts) {
    const holds = HOLDS[part]
    if (holds)
      for (const name of new Set([...a.of.keys(), ...b.of.keys()]))
        if (holds.test(name)) put(name, b.of.get(name))
  }
  if (parts.includes('frame') && (a.of.has('p:xfrm') || b.of.has('p:xfrm')))
    put('p:xfrm', b.of.get('p:xfrm'))
  const frame = parts.includes('frame')
  const look = parts.includes('look')
  if ((frame || look) && (a.of.has('p:spPr') || b.of.has('p:spPr'))) {
    const [p, q] = [splitProps(a.of.get('p:spPr')), splitProps(b.of.get('p:spPr'))]
    const props = look ? q : p
    put('p:spPr', `${props.open}${(frame ? q : p).frame}${props.rest}</p:spPr>`)
  }
  if (look) put('p:style', b.of.get('p:style'))
  const inOrder = [...out].sort(([x], [y]) => rank(x) - rank(y))
  return a.open + inOrder.map(([, xml]) => xml).join('') + a.close
}

// ── Writing it on the slide ─────────────────────────────────────────────

const CNVPR = /<p:cNvPr\b[^>]*>/g
const OWN_ID = /(\sid=["'])(\d+)(?=["'])/
const CREATION = /(<a16:creationId\b[^>]*\sid=")([^"]*)(")/g

const idOf = (xml: string): string =>
  OWN_ID.exec(/<p:cNvPr\b[^>]*>/.exec(xml)?.[0] ?? '')?.[2] ?? ''

/** Gives the objects in a piece the ids they have here; a number something else has is not used twice. */
function renumber(
  xml: string,
  own: string | undefined,
  used: Set<string>,
  ids: Map<string, string>,
) {
  let first = true
  let next = Math.max(1, ...[...used].map(Number)) + 1
  return xml.replace(CNVPR, (tag) => {
    const old = OWN_ID.exec(tag)?.[2]
    if (old === undefined) return tag
    let id = first && own !== undefined ? own : old
    if (!(first && own !== undefined)) while (used.has(id)) id = String(next++)
    first = false
    used.add(id)
    ids.set(old, id)
    return tag.replace(OWN_ID, `$1${id}`)
  })
}

/** A connector holds on to the counterparts of what it held there, or to nothing. */
const reglue = (xml: string, ids: ReadonlyMap<string, string>): string =>
  xml.replace(/<a:(?:st|end)Cxn\b[^>]*\/>/g, (tag) => {
    const id = ids.get(/\sid="(\d+)"/.exec(tag)?.[1] ?? '')
    return id === undefined ? '' : tag.replace(OWN_ID, `$1${id}`)
  })

const newMark = (): string => /\{[^}]*\}/.exec(creationIdXml())![0]

/** An object as its bytes, until the slide is read again */
const bareElement = (xml: string, place: number): SlideElement => ({
  id: `taken_${place}`,
  type: 'passthrough',
  kind: 'unknown',
  anchor: { spIndex: place, originalXml: xml, range: [0, 0] },
  transform: { offset: { x: 0, y: 0, cx: 0, cy: 0 }, rot: 0, flipH: false, flipV: false },
})

function relist(slide: Slide, elements: SlideElement[]): void {
  slide.elements = elements
  slide.structureDirty = true
}

/** Writes it on the slide; null when something does not fit, with the slide half done. */
export function applySlideTake(
  opened: OpenedPptx,
  index: number,
  take: SlideTake,
): { slide: Slide } | null {
  const slide = opened.deck.slides[index]
  if (!slide) return null
  const { archive } = opened
  const ids = new Map(take.ids)

  // the placeholders of a slide are those of its layout: before the objects
  if (take.layout !== undefined) {
    const named = listLayouts(archive).filter((l) => l.name === take.layout)
    // of two designs with a layout of that name, the one the slide has
    const master = archive.resolveSlideChain(slide.path).masterPath
    const layout =
      named.find((l) =>
        [...archive.readRels(l.path).values()].some(
          (r) => resolveTarget(l.path, r.target) === master,
        ),
      ) ?? named[0]
    const rel = [...archive.readRels(slide.path).values()].find((r) =>
      r.type.endsWith('/slideLayout'),
    )
    if (!layout || !rel || !retargetRelationshipTarget(archive, slide.path, rel.id, layout.path))
      return null
    slide.structureDirty = true
  }

  const removed = take.removed.map((place) => slide.elements[place])
  const into = take.objects.map((o) => (o.into === undefined ? undefined : slide.elements[o.into]))
  if (into.some((el, i) => !el && take.objects[i]!.into !== undefined)) return null
  const pieces = landSlidePieces(
    opened,
    slide,
    take.objects.map((o) => o.piece),
  )

  // the changed ones first: what is new may be held by, or hold on to, what is there
  const written = new Map<SlideElement, string>()
  const bytes = new Map(slide.elements.map((el) => [el, patchedElementXml(el)]))
  const used = new Set<string>()
  for (const xml of bytes.values())
    for (const [tag] of xml.matchAll(CNVPR)) used.add(OWN_ID.exec(tag)?.[2] ?? '')
  for (const [i, el] of into.entries()) {
    if (!el) continue
    const [mine, theirs] = [bytes.get(el)!, pieces[i]!]
    const own = idOf(mine)
    const { parts } = take.objects[i]!
    if (parts) {
      const xml = withParts(mine, reglue(theirs, ids), parts)
      if (!xml) return null
      written.set(
        el,
        xml.replace(/<p:cNvPr\b[^>]*>/, (tag) => tag.replace(OWN_ID, `$1${own}`)),
      )
      continue
    }
    for (const [tag] of mine.matchAll(CNVPR)) used.delete(OWN_ID.exec(tag)?.[2] ?? '')
    written.set(el, renumber(theirs, own, used, ids))
  }

  const added: Array<{ xml: string; under: string[]; id: string }> = []
  const marks = new Set(
    [...bytes.values()].flatMap((xml) => [...xml.matchAll(CREATION)].map((m) => m[2]!)),
  )
  take.objects.forEach((o, i) => {
    if (o.into !== undefined) return
    const xml = renumber(pieces[i]!, undefined, used, ids).replace(
      CREATION,
      (all, head: string, mark: string, end: string) =>
        marks.has(mark) ? `${head}${newMark()}${end}` : all,
    )
    added.push({ xml, under: o.under ?? [], id: idOf(xml) })
  })
  for (const [el, xml] of written) {
    const whole = !take.objects[into.indexOf(el)]!.parts
    const at = slide.elements.indexOf(el)
    const elements = [...slide.elements]
    elements[at] = {
      ...bareElement(whole ? reglue(xml, ids) : xml, at),
      id: el.id,
    }
    elements[at]!.anchor.gapAfter = el.anchor.gapAfter
    relist(slide, elements)
    cleanupDeletedElementResources(opened, slide, bytes.get(el)!)
  }

  for (const el of removed) if (!el || !deleteElement(opened, slide, el.id)) return null

  if (take.order) {
    const at = new Map(take.order.map((id, i) => [ids.get(id), i]))
    const known = slide.elements.filter((el) => at.has(idOf(el.anchor.originalXml)))
    const sorted = [...known].sort(
      (x, y) => at.get(idOf(x.anchor.originalXml))! - at.get(idOf(y.anchor.originalXml))!,
    )
    let next = 0
    relist(
      slide,
      slide.elements.map((el) => (known.includes(el) ? sorted[next++]! : el)),
    )
  }
  for (const { xml, under } of added) {
    const below = under
      .map((id) => ids.get(id))
      .map((id) => slide.elements.findIndex((el) => id && idOf(el.anchor.originalXml) === id))
      .find((place) => place >= 0)
    const elements = [...slide.elements]
    elements.splice((below ?? -1) + 1, 0, bareElement(reglue(xml, ids), elements.length))
    relist(slide, elements)
  }

  if (take.background) {
    const { piece, shapesHidden } = take.background
    const xml = piece ? landSlidePieces(opened, slide, [piece])[0]! : ''
    const bare = slide.bodyPrefix.replace(/<p:bg(?:\s[^>]*)?>[\s\S]*?<\/p:bg>/, '')
    slide.bodyPrefix = bare.replace(/<p:cSld\b[^>]*>/, (tag) => tag + xml)
    slide.structureDirty = true
    if (masterShapesHidden(slide) !== shapesHidden)
      setSlideBgGraphicsHidden(opened, slide, shapesHidden)
  }
  if (take.transition !== undefined) {
    const xml = take.transition ? landSlidePieces(opened, slide, [take.transition])[0]! : ''
    const tail = slideTail(slide.bodySuffix)
    const at = tail.transition ? tail.at(tail.transition) : tail.rest
    slide.bodySuffix =
      slide.bodySuffix.slice(0, at) + xml + slide.bodySuffix.slice(at + tail.transition.length)
    slide.structureDirty = true
  }
  if (take.animation !== undefined) {
    const landed = take.animation ? landSlidePieces(opened, slide, [take.animation])[0]! : ''
    // an effect of an object that is not here has nothing to run on
    const gone = new Set<number>()
    let none = Math.max(1, ...[...used].map(Number)) + 1
    const xml = landed.replace(/(\sspid=")(\d+)"/g, (_all, head: string, id: string) => {
      let here = ids.get(id)
      if (here === undefined) {
        ids.set(id, (here = String(none++)))
        gone.add(Number(here))
      }
      return `${head}${here}"`
    })
    const tail = slideTail(slide.bodySuffix)
    const at = tail.timing
      ? tail.at(tail.timing)
      : tail.transition
        ? tail.at(tail.transition) + tail.transition.length
        : tail.rest
    slide.bodySuffix =
      slide.bodySuffix.slice(0, at) + xml + slide.bodySuffix.slice(at + tail.timing.length)
    slide.structureDirty = true
    if (gone.size) pruneTimingForSpids(slide, gone)
  }
  if (take.hidden !== undefined) setSlideHidden(slide, take.hidden)
  if (take.notes !== undefined) setSlideNotes(opened, index, take.notes)
  if (take.comments) addMissingComments(opened, slide.path, take.comments, ids)

  const fresh = materializeSlide(opened, index)
  return fresh && { slide: fresh }
}
