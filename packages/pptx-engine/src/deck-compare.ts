/**
 * What another deck has differently: which slides of the two belong together, which objects on
 * them, and what of each is not the same. Nothing is changed here; deck-take.ts brings a
 * difference over.
 *
 * Slides and objects are told by the numbers PowerPoint gives them, which a copy of a file keeps.
 * What was made anew, or went through another program, is told by what is on it.
 */
import { getSlideComments, missingComments, type SlideComment } from './comments'
import {
  allSaid,
  attrOf,
  childNamed,
  childSpans,
  descendant,
  elementsOf,
  plainText,
  readXml,
  saidBy,
  type XmlEl,
  type XmlNames,
} from './compare-xml'
import { crc32 } from './crc32'
import { getSlideHidden, patchedElementXml, patchSlideXml } from './index'
import { getSlideNotes } from './notes'
import { partBytes, partSize, type Part } from './parts'
import type { OpenedPptx } from './index'
import { listLayouts } from './slide-transfer'
import type { Slide, SlideElement } from './types'
import { unescapeXml } from './xml-utils'
import { resolveTarget, type PackageArchive } from './zip'

/** What of an object can be brought over by itself */
export type ChangePart = 'frame' | 'look' | 'text' | 'picture' | 'content' | 'info'

/** What about it is not the same, in more words */
export type ChangeWhat =
  | 'moved'
  | 'resized'
  | 'turned'
  | 'shape'
  | 'fill'
  | 'line'
  | 'effects'
  | 'style'
  | 'words'
  | 'wordsLook'
  | 'image'
  | 'crop'
  | 'imageLook'
  | 'alt'
  | 'link'
  | 'settings'
  | 'cells'
  | 'grid'
  | 'tableLook'
  | 'chart'
  | 'smartart'
  | 'members'
  | 'other'

export interface ObjectPartChange {
  part: ChangePart
  what: ChangeWhat[]
}

export interface ObjectChange {
  /** added: only the other deck has it; removed: only this one */
  kind: 'added' | 'removed' | 'changed'
  /** Place in the elements of the slide of this deck, and of the other */
  mine?: number
  other?: number
  /** The object in this deck */
  sourceId?: string
  /** The object in the other */
  otherId?: string
  type: SlideElement['type']
  name: string
  parts: ObjectPartChange[]
  /** It comes over as one piece: its parts say what is not the same but do not come by themselves */
  whole?: boolean
  /** The text of both where it is not the same */
  words?: { mine: string; other: string }
  /** The cells of a table with another text */
  cells?: Array<{ row: number; col: number; mine: string; other: string }>
}

export type SlideAspect =
  'layout' | 'background' | 'order' | 'transition' | 'animation' | 'hidden' | 'notes' | 'comments'

export interface AspectChange {
  aspect: SlideAspect
  /** The name of the layout, or the notes */
  mine?: string
  other?: string
  /** What the other deck has: a transition, animations, that the slide is hidden */
  has?: boolean
  /** The layout is not among those of this deck: it cannot be taken over */
  missing?: boolean
  /** Comments that this deck does not have */
  comments?: SlideComment[]
}

export interface SlideComparison {
  /** Its place in this deck; absent when only the other has it */
  mine?: number
  other?: number
  /** It comes at another place among the slides both decks have */
  moved?: boolean
  objects: ObjectChange[]
  aspects: AspectChange[]
}

export interface DeckComparison {
  /** In the order of this deck, one that it does not have after the one it follows in the other */
  slides: SlideComparison[]
  /** Another slide size */
  size: boolean
  /** Other colors, fonts or master */
  design: boolean
}

// ── The parts of a package by what is in them ───────────────────────────

const partMarks = new WeakMap<object, string>()

/** The same for two parts with the same bytes. One that is still in a file is not read for it. */
function partMark(part: Part): string {
  let mark = partMarks.get(part)
  if (mark === undefined) {
    const known = (part as { crc?: unknown }).crc
    const crc = typeof known === 'number' ? known : crc32(partBytes(part))
    partMarks.set(part, (mark = `${partSize(part)}:${crc >>> 0}`))
  }
  return mark
}

const partSaid = new WeakMap<object, string>()

/** What the XML of a chart or a diagram says. The workbook behind a chart is written anew at every save. */
function saidByPart(archive: PackageArchive, path: string): string {
  const part = archive.entries.part(path)
  if (!part) return ''
  let said = partSaid.get(part)
  if (said === undefined) {
    const root = readXml(archive.readText(path) ?? '')[0]
    const rels = archive.readRels(path)
    const names: XmlNames = {
      rel: (id) => {
        const target = rels.get(id)
        if (!target) return ''
        if (target.targetMode === 'External') return target.target
        const image = archive.entries.part(resolveTarget(path, target.target))
        return image ? partMark(image) : ''
      },
      shape: (id) => id,
    }
    const kept =
      root &&
      elementsOf(root).filter(
        (el) =>
          !/^(c:externalData|c:userShapes|c:extLst|c:roundedCorners|c:date1904|mc:AlternateContent|dgm:extLst|cx:clrMapOvr)$/.test(
            el.name,
          ),
      )
    partSaid.set(part, (said = allSaid(kept ?? [], names)))
  }
  return said
}

/** The names a piece of this slide is compared by. A slide it jumps to goes by its counterpart. */
function namesOn(
  opened: OpenedPptx,
  slide: Slide,
  slideName: (path: string) => string,
  shape: (id: string) => string,
): XmlNames {
  const { archive } = opened
  const rels = archive.readRels(slide.path)
  const known = new Map<string, string>()
  const read = (id: string): string => {
    const rel = rels.get(id)
    if (!rel) return ''
    if (rel.targetMode === 'External') return rel.target
    const path = resolveTarget(slide.path, rel.target)
    const kind = rel.type.slice(rel.type.lastIndexOf('/') + 1)
    if (kind === 'slide') return `slide ${slideName(path)}`
    if (/^(chart|chartEx|diagramData)$/.test(kind)) return `${kind} ${saidByPart(archive, path)}`
    if (/^diagram/.test(kind)) {
      const own = /\buniqueId="([^"]*)"/.exec(archive.readText(path) ?? '')?.[1]
      if (own) return `${kind} ${own}`
    }
    const part = archive.entries.part(path)
    return part ? partMark(part) : ''
  }
  return {
    shape,
    rel: (id) => {
      let name = known.get(id)
      if (name === undefined) known.set(id, (name = read(id)))
      return name
    },
  }
}

// ── Which slides belong together ────────────────────────────────────────

const PRESENTATION = 'ppt/presentation.xml'

/** The number a deck gives each of its slides, by the path of the slide */
function slideNumbers(archive: PackageArchive): Map<string, string> {
  const rels = archive.readRels(PRESENTATION)
  const out = new Map<string, string>()
  for (const [tag] of (archive.readText(PRESENTATION) ?? '').matchAll(/<p:sldId\b[^>]*>/g)) {
    const id = /\sid=["'](\d+)["']/.exec(tag)?.[1]
    const rel = rels.get(/\sr:id=["']([^"']+)["']/.exec(tag)?.[1] ?? '')
    if (id && rel) out.set(resolveTarget(PRESENTATION, rel.target), id)
  }
  return out
}

interface SlideFacts {
  slide: Slide
  xml: string
  number?: string | undefined
  creation?: string | undefined
  words: Map<string, number>
  frames: Map<string, number>
}

const count = (items: Iterable<string>): Map<string, number> => {
  const out = new Map<string, number>()
  for (const item of items) out.set(item, (out.get(item) ?? 0) + 1)
  return out
}

const textIn = (xml: string): string =>
  [...xml.matchAll(/<(?:a|m):t(?:\s[^>]*)?>([^<]*)</g)].map((m) => m[1]).join(' ')

const wordsOf = (text: string): Map<string, number> =>
  count(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])

const sum = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0)

/** How much of two bags is in both, from 0 to 1; null when neither has anything in it */
function alike(a: Map<string, number>, b: Map<string, number>): number | null {
  const all = sum(a) + sum(b)
  if (!all) return null
  let both = 0
  for (const [item, n] of a) both += Math.min(n, b.get(item) ?? 0)
  return (2 * both) / all
}

function factsOf(opened: OpenedPptx): SlideFacts[] {
  const numbers = slideNumbers(opened.archive)
  return opened.deck.slides.map((slide) => {
    const xml = patchSlideXml(slide)
    return {
      slide,
      xml,
      number: numbers.get(slide.path),
      creation: /<p14:creationId\b[^>]*\sval="([1-9]\d*)"/.exec(slide.bodySuffix)?.[1],
      words: wordsOf(textIn(xml)),
      frames: count(slide.elements.map((el) => `${el.type} ${frameKey(el)}`)),
    }
  })
}

const PT = 12700
function frameKey(el: SlideElement): string {
  const { x, y, cx, cy } = el.transform.offset
  return [x, y, cx, cy].map((v) => Math.round(v / PT / 2)).join()
}

function slideLikeness(a: SlideFacts, b: SlideFacts): number {
  const words = alike(a.words, b.words)
  const frames = alike(a.frames, b.frames)
  if (words === null) return frames ?? 1
  return frames === null ? words : words * 0.7 + frames * 0.3
}

/** Pairs those that share a key nobody else on either side has */
function pairByKey<T>(
  mine: readonly T[],
  other: readonly T[],
  mates: Map<T, T>,
  taken: Set<T>,
  key: (item: T) => string | undefined,
  fits: (a: T, b: T) => boolean = () => true,
): void {
  const by = (items: readonly T[]): Map<string, T | null> => {
    const out = new Map<string, T | null>()
    for (const item of items) {
      const k = key(item)
      if (k !== undefined) out.set(k, out.has(k) ? null : item)
    }
    return out
  }
  const there = by(other)
  for (const [k, a] of by(mine)) {
    const b = there.get(k)
    if (a && b && !mates.has(a) && !taken.has(b) && fits(a, b)) {
      mates.set(a, b)
      taken.add(b)
    }
  }
}

/** Pairs the rest by how alike they are, the most alike first */
function pairByLikeness<T>(
  mine: readonly T[],
  other: readonly T[],
  mates: Map<T, T>,
  taken: Set<T>,
  likeness: (a: T, b: T) => number,
  least: number,
): void {
  const pairs: Array<{ a: T; b: T; how: number; far: number }> = []
  mine.forEach((a, i) => {
    if (mates.has(a)) return
    other.forEach((b, j) => {
      if (taken.has(b)) return
      const how = likeness(a, b)
      if (how >= least) pairs.push({ a, b, how, far: Math.abs(i - j) })
    })
  })
  pairs.sort((x, y) => y.how - x.how || x.far - y.far)
  for (const { a, b } of pairs) {
    if (mates.has(a) || taken.has(b)) continue
    mates.set(a, b)
    taken.add(b)
  }
}

function pairSlides(mine: SlideFacts[], other: SlideFacts[]): Map<SlideFacts, SlideFacts> {
  const mates = new Map<SlideFacts, SlideFacts>()
  const taken = new Set<SlideFacts>()
  pairByKey(mine, other, mates, taken, (s) => s.creation && `${s.creation}/${s.number}`)
  pairByKey(mine, other, mates, taken, (s) => s.creation)
  // every deck counts its slides from 256: the number alone says little
  const known = (a: SlideFacts, b: SlideFacts): boolean =>
    !(a.creation && b.creation) && slideLikeness(a, b) >= 0.3
  pairByKey(mine, other, mates, taken, (s) => s.number, known)
  // a deck that shares most of its slides with the other is a copy of it
  if (mates.size * 2 >= Math.min(mine.length, other.length))
    pairByKey(
      mine,
      other,
      mates,
      taken,
      (s) => s.number,
      (a, b) => !(a.creation && b.creation),
    )
  // a slide that has another mark was made anew: it is the same one only when all of it is
  const likeness = (a: SlideFacts, b: SlideFacts): number => {
    const how = slideLikeness(a, b)
    return a.creation && b.creation && how < 0.98 ? 0 : how
  }
  pairByLikeness(mine, other, mates, taken, likeness, 0.5)
  return mates
}

/** The members of the longest run that is already in order; the others are the ones that moved */
function inOrder(places: readonly number[]): Set<number> {
  const best: number[] = []
  const before: number[] = []
  const tails: number[] = []
  places.forEach((place, i) => {
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (places[tails[mid]!]! < place) lo = mid + 1
      else hi = mid
    }
    before[i] = lo ? tails[lo - 1]! : -1
    tails[lo] = i
    best[i] = lo
  })
  const out = new Set<number>()
  for (let i = tails.at(-1) ?? -1; i >= 0; i = before[i]!) out.add(i)
  return out
}

// ── Which objects belong together ───────────────────────────────────────

interface ObjectFacts {
  place: number
  el: SlideElement
  xml: string
  /** cNvPr id */
  id: string
  creation?: string | undefined
  name: string
  placeholder?: string | undefined
  text: string
  words: Map<string, number>
}

function objectFacts(slide: Slide): ObjectFacts[] {
  return slide.elements.map((el, place) => {
    const xml = patchedElementXml(el)
    const open = /<p:cNvPr\b[^>]*?(\/?)>/.exec(xml)
    const own = !open
      ? ''
      : open[1]
        ? open[0]
        : xml.slice(open.index, xml.indexOf('</p:cNvPr>', open.index))
    const ph = el.type === 'group' ? undefined : /<p:ph\b[^>]*>/.exec(xml)?.[0]
    const text = textIn(xml)
    return {
      place,
      el,
      xml,
      id: /\sid=["'](\d+)["']/.exec(open?.[0] ?? '')?.[1] ?? '',
      creation: /<a16:creationId\b[^>]*\sid="([^"]*)"/.exec(own)?.[1],
      name: unescapeXml(attrOf(readXml(open?.[0] ?? '')[0], 'name') ?? ''),
      placeholder:
        ph &&
        `${/\stype="([^"]*)"/.exec(ph)?.[1] ?? 'body'} ${/\sidx="([^"]*)"/.exec(ph)?.[1] ?? ''}`,
      text,
      words: wordsOf(text),
    }
  })
}

/** A box and a text box are the same kind of thing: one becomes the other by an edit */
const family = (el: SlideElement): string => (el.type === 'text' ? 'shape' : el.type)

/** How much of the area of two frames is in both */
function overlap(a: SlideElement, b: SlideElement): number {
  const [p, q] = [a.transform.offset, b.transform.offset]
  const w = Math.min(p.x + p.cx, q.x + q.cx) - Math.max(p.x, q.x)
  const h = Math.min(p.y + p.cy, q.y + q.cy) - Math.max(p.y, q.y)
  if (w < 0 || h < 0) return 0
  // a line has no area
  const area = (o: { cx: number; cy: number }): number => Math.max(o.cx, 1) * Math.max(o.cy, 1)
  const both = Math.max(w, 1) * Math.max(h, 1)
  return both / (area(p) + area(q) - both)
}

function objectLikeness(a: ObjectFacts, b: ObjectFacts): number {
  if (family(a.el) !== family(b.el)) return 0
  const place = overlap(a.el, b.el)
  const words = alike(a.words, b.words)
  return words === null ? place : words * 0.6 + place * 0.4
}

function pairObjects(mine: ObjectFacts[], other: ObjectFacts[]): Map<ObjectFacts, ObjectFacts> {
  const mates = new Map<ObjectFacts, ObjectFacts>()
  const taken = new Set<ObjectFacts>()
  const sameFamily = (a: ObjectFacts, b: ObjectFacts): boolean => family(a.el) === family(b.el)
  pairByKey(mine, other, mates, taken, (o) => o.creation, sameFamily)
  const bothTold = (a: ObjectFacts, b: ObjectFacts): boolean => !!a.creation && !!b.creation
  pairByKey(
    mine,
    other,
    mates,
    taken,
    (o) => o.id || undefined,
    (a, b) =>
      sameFamily(a, b) && !bothTold(a, b) && (a.name === b.name || objectLikeness(a, b) >= 0.3),
  )
  pairByKey(mine, other, mates, taken, (o) => o.placeholder, sameFamily)
  pairByLikeness(mine, other, mates, taken, objectLikeness, 0.6)
  return mates
}

// ── What is not the same ────────────────────────────────────────────────

const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill']
const EFFECTS = ['a:effectLst', 'a:effectDag', 'a:scene3d', 'a:sp3d']

function frameWhat(mine: XmlEl | undefined, other: XmlEl | undefined): ChangeWhat[] {
  if (!mine || !other) return mine === other ? [] : ['moved']
  const differs = (child: string): boolean =>
    JSON.stringify(childNamed(mine, child)?.attrs) !==
    JSON.stringify(childNamed(other, child)?.attrs)
  const what: ChangeWhat[] = []
  if (differs('a:off')) what.push('moved')
  if (differs('a:ext') || differs('a:chExt')) what.push('resized')
  if (['rot', 'flipH', 'flipV'].some((a) => (attrOf(mine, a) ?? '0') !== (attrOf(other, a) ?? '0')))
    what.push('turned')
  return what
}

interface Sides {
  mine: XmlEl
  other: XmlEl
  names: { mine: XmlNames; other: XmlNames }
}

const differ = (
  { names }: Sides,
  mine: readonly (XmlEl | undefined)[],
  other: readonly (XmlEl | undefined)[],
): boolean => allSaid(mine, names.mine) !== allSaid(other, names.other)

function lookWhat(s: Sides): ChangeWhat[] {
  const props = (el: XmlEl): XmlEl[] => elementsOf(childNamed(el, 'p:spPr') ?? el)
  const [mine, other] = [props(s.mine), props(s.other)]
  const pick = (els: XmlEl[], names: string[]): XmlEl[] =>
    els.filter((el) => names.includes(el.name))
  const kinds: Array<[ChangeWhat, string[]]> = [
    ['shape', ['a:prstGeom', 'a:custGeom']],
    ['fill', FILLS],
    ['line', ['a:ln']],
    ['effects', EFFECTS],
  ]
  const what = kinds.flatMap(([kind, names]) =>
    differ(s, pick(mine, names), pick(other, names)) ? [kind] : [],
  )
  if (differ(s, [childNamed(s.mine, 'p:style')], [childNamed(s.other, 'p:style')]))
    what.push('style')
  return what
}

function infoWhat(s: Sides): ChangeWhat[] {
  const head = (el: XmlEl): XmlEl | undefined =>
    elementsOf(el).find((c) => /^p:nv\w+Pr$/.test(c.name))
  const [mine, other] = [head(s.mine), head(s.other)]
  if (!differ(s, [mine], [other])) return []
  const [a, b] = [childNamed(mine, 'p:cNvPr'), childNamed(other, 'p:cNvPr')]
  const what: ChangeWhat[] = []
  if (['descr', 'title'].some((n) => (attrOf(a, n) ?? '') !== (attrOf(b, n) ?? '')))
    what.push('alt')
  const links = (el: XmlEl | undefined): XmlEl[] =>
    el ? elementsOf(el).filter((c) => /^a:hlink/.test(c.name)) : []
  if (differ(s, links(a), links(b))) what.push('link')
  return what.length ? what : ['settings']
}

function pictureWhat(s: Sides): ChangeWhat[] {
  const [mine, other] = [childNamed(s.mine, 'p:blipFill'), childNamed(s.other, 'p:blipFill')]
  if (!differ(s, [mine], [other])) return []
  const image = (el: XmlEl | undefined, names: XmlNames): string =>
    names.rel(attrOf(descendant(el, 'asvg:svgBlip') ?? childNamed(el, 'a:blip'), 'r:embed') ?? '')
  if (image(mine, s.names.mine) !== image(other, s.names.other)) return ['image']
  return differ(s, [childNamed(mine, 'a:srcRect')], [childNamed(other, 'a:srcRect')])
    ? ['crop']
    : ['imageLook']
}

type Cells = NonNullable<ObjectChange['cells']>

function tableWhat(s: Sides): { what: ChangeWhat[]; cells: Cells } {
  const rows = (el: XmlEl): string[][] => {
    const table = descendant(el, 'a:tbl')
    return (table ? elementsOf(table) : [])
      .filter((r) => r.name === 'a:tr')
      .map((r) =>
        elementsOf(r)
          .filter((c) => c.name === 'a:tc')
          .map(plainText),
      )
  }
  const [mine, other] = [rows(s.mine), rows(s.other)]
  if (mine.length !== other.length || mine[0]?.length !== other[0]?.length)
    return { what: ['grid'], cells: [] }
  const cells = other.flatMap((row, r) =>
    row.flatMap((text, c) => {
      const own = mine[r]?.[c] ?? ''
      return own === text ? [] : [{ row: r, col: c, mine: own, other: text }]
    }),
  )
  return { what: [cells.length ? 'cells' : 'tableLook'], cells }
}

/** The object inside a markup-compatibility block that says what the block is */
const shown = (el: XmlEl): XmlEl =>
  el.name === 'mc:AlternateContent' ? (elementsOf(childNamed(el, 'mc:Choice') ?? el)[0] ?? el) : el

function objectChange(
  mine: ObjectFacts,
  other: ObjectFacts,
  names: { mine: XmlNames; other: XmlNames },
): ObjectChange | null {
  const [mineEl, otherEl] = [readXml(mine.xml)[0], readXml(other.xml)[0]]
  if (!mineEl || !otherEl) return null
  if (saidBy(mineEl, names.mine) === saidBy(otherEl, names.other)) return null
  const s: Sides = { mine: shown(mineEl), other: shown(otherEl), names }
  const parts: ObjectPartChange[] = []
  const add = (part: ChangePart, what: ChangeWhat[]): void => {
    if (what.length) parts.push({ part, what })
  }
  const change: ObjectChange = {
    kind: 'changed',
    mine: mine.place,
    other: other.place,
    sourceId: mine.el.id,
    otherId: other.el.id,
    type: other.el.type,
    name: mine.name,
    parts,
  }
  const words = (a: string, b: string): boolean => {
    if (a !== b) change.words = { mine: a, other: b }
    return a !== b
  }
  const kind = s.mine.name
  // a block is one thing for whoever writes it, and so is an object that became another
  if (mineEl.name !== otherEl.name || kind !== s.other.name || mineEl !== s.mine)
    change.whole = true
  if (kind === 'p:grpSp') {
    change.whole = true
    const frame = (el: XmlEl): XmlEl | undefined =>
      childNamed(childNamed(el, 'p:grpSpPr'), 'a:xfrm')
    add('frame', frameWhat(frame(s.mine), frame(s.other)))
    add('info', infoWhat(s))
    const members = (el: XmlEl): XmlEl[] => elementsOf(el).filter((c) => c.name !== 'p:nvGrpSpPr')
    if (words(plainText(s.mine), plainText(s.other))) add('text', ['words'])
    else if (!parts.length || differ(s, members(s.mine).slice(1), members(s.other).slice(1)))
      add('content', ['members'])
    return change
  }
  if (kind === 'p:graphicFrame') {
    add('frame', frameWhat(childNamed(s.mine, 'p:xfrm'), childNamed(s.other, 'p:xfrm')))
    const [a, b] = [childNamed(s.mine, 'a:graphic'), childNamed(s.other, 'a:graphic')]
    if (differ(s, [a], [b])) {
      if (descendant(b, 'a:tbl') && descendant(a, 'a:tbl')) {
        const { what, cells } = tableWhat(s)
        if (cells.length) change.cells = cells
        add('content', what)
        // the rows say how high the frame is
        change.whole = true
      } else if (/chart/i.test(attrOf(childNamed(b, 'a:graphicData'), 'uri') ?? ''))
        add('content', ['chart'])
      else if (descendant(b, 'dgm:relIds')) add('content', ['smartart'])
      else add('content', ['other'])
    }
    add('info', infoWhat(s))
  } else {
    const frame = (el: XmlEl): XmlEl | undefined => childNamed(childNamed(el, 'p:spPr'), 'a:xfrm')
    if (differ(s, [frame(s.mine)], [frame(s.other)]))
      add('frame', frameWhat(frame(s.mine), frame(s.other)))
    if (kind === 'p:pic') add('picture', pictureWhat(s))
    const [a, b] = [childNamed(s.mine, 'p:txBody'), childNamed(s.other, 'p:txBody')]
    if (differ(s, [a], [b]))
      add('text', words(plainText(a), plainText(b)) ? ['words'] : ['wordsLook'])
    add('look', lookWhat(s))
    add('info', infoWhat(s))
  }
  if (!parts.length) {
    change.whole = true
    add('content', ['other'])
  }
  return change
}

// ── The slide around its objects ────────────────────────────────────────

/** The pieces of a slide after its objects, by where they are in its suffix */
export function slideTail(suffix: string): {
  transition: string
  timing: string
  at: (piece: string) => number
  rest: number
} {
  const from = suffix.indexOf('</p:cSld>') + '</p:cSld>'.length
  const to = suffix.lastIndexOf('</p:sld>')
  const spans = childSpans(`<x>${suffix.slice(from, to < 0 ? undefined : to)}</x>`)
  const pieces = (spans?.children ?? []).map((c) => ({
    ...c,
    xml: suffix.slice(from + c.start - 3, from + c.end - 3),
  }))
  const find = (tag: string): string =>
    pieces.find(
      (p) => p.name === tag || (p.name === 'mc:AlternateContent' && p.xml.includes(`<${tag}`)),
    )?.xml ?? ''
  const override = pieces.find((p) => p.name === 'p:clrMapOvr')
  return {
    transition: find('p:transition'),
    timing: find('p:timing'),
    at: (piece) => (piece ? suffix.indexOf(piece, from) : -1),
    // a transition comes right after the color map, before everything else
    rest: override ? from + override.end - 3 : from,
  }
}

export const slideBackground = (slide: Slide): string =>
  /<p:bg(?:\s[^>]*)?>[\s\S]*?<\/p:bg>/.exec(slide.bodyPrefix)?.[0] ?? ''

export const masterShapesHidden = (slide: Slide): boolean =>
  /<p:sld\b[^>]*\sshowMasterSp="(?:0|false)"/.test(slide.bodyPrefix)

/** As it is written in the file */
export const layoutName = (archive: PackageArchive, slide: Slide): string => {
  const path = archive.resolveSlideChain(slide.path).layoutPath
  const root = path && readXml(/<p:cSld\b[^>]*>/.exec(archive.readText(path) ?? '')?.[0] ?? '')[0]
  return (root && attrOf(root, 'name')) || ''
}

function aspectChanges(
  mine: { opened: OpenedPptx; slide: Slide; names: XmlNames },
  other: { opened: OpenedPptx; slide: Slide; names: XmlNames },
): AspectChange[] {
  const out: AspectChange[] = []
  const said = ({ names }: typeof mine, xml: string): string => allSaid(readXml(xml), names)
  const [a, b] = [mine.opened.archive, other.opened.archive]

  const layouts = [layoutName(a, mine.slide), layoutName(b, other.slide)] as const
  if (layouts[0] !== layouts[1])
    out.push({
      aspect: 'layout',
      mine: unescapeXml(layouts[0]),
      other: unescapeXml(layouts[1]),
      ...(listLayouts(a).some((l) => l.name === layouts[1]) ? {} : { missing: true }),
    })

  if (
    said(mine, slideBackground(mine.slide)) !== said(other, slideBackground(other.slide)) ||
    masterShapesHidden(mine.slide) !== masterShapesHidden(other.slide)
  )
    out.push({ aspect: 'background', has: !!slideBackground(other.slide) })

  const [p, q] = [slideTail(mine.slide.bodySuffix), slideTail(other.slide.bodySuffix)]
  if (said(mine, p.transition) !== said(other, q.transition))
    out.push({ aspect: 'transition', has: !!q.transition })
  // a timing that runs nothing is what is left when the last animation goes
  const timing = (xml: string): string => (/<p:(?:spTgt|inkTgt|sldTgt)\b/.test(xml) ? xml : '')
  if (said(mine, timing(p.timing)) !== said(other, timing(q.timing)))
    out.push({ aspect: 'animation', has: !!timing(q.timing) })

  const hidden = getSlideHidden(other.slide)
  if (getSlideHidden(mine.slide) !== hidden) out.push({ aspect: 'hidden', has: hidden })

  const notes = [getSlideNotes(a, mine.slide.path), getSlideNotes(b, other.slide.path)] as const
  if (notes[0] !== notes[1]) out.push({ aspect: 'notes', mine: notes[0], other: notes[1] })

  const comments = missingComments(
    getSlideComments(a, mine.slide.path),
    getSlideComments(b, other.slide.path),
  )
  if (comments.length) out.push({ aspect: 'comments', comments })
  return out
}

/** The objects of two slides and which belong together, by their places */
export interface ObjectPairs {
  mine: ObjectFacts[]
  other: ObjectFacts[]
  /** of the other deck → of this one */
  mates: Map<ObjectFacts, ObjectFacts>
  /** cNvPr ids there → here, of the members of groups too */
  ids: Map<string, string>
}

/** The ids of the objects in a piece, in order, by the mark each has */
const idsIn = (xml: string): Array<{ id: string; mark: string | undefined }> =>
  [...xml.matchAll(/<p:cNvPr\b[^>]*?(\/?)>/g)].map((m) => ({
    id: /\sid=["'](\d+)["']/.exec(m[0])?.[1] ?? '',
    mark: m[1]
      ? undefined
      : /<a16:creationId\b[^>]*\sid="([^"]*)"/.exec(
          xml.slice(m.index, xml.indexOf('</p:cNvPr>', m.index)),
        )?.[1],
  }))

/** The members of two groups that belong together: by mark, by number, and by place in groups as long */
function pairIds(mine: string, other: string, ids: Map<string, string>): void {
  const [a, b] = [idsIn(mine), idsIn(other)]
  b.forEach((there, i) => {
    const here =
      i === 0
        ? a[0]
        : (a.find((h) => h.mark && h.mark === there.mark) ??
          a.find((h) => h.id === there.id && !(h.mark && there.mark)) ??
          (a.length === b.length ? a[i] : undefined))
    if (here && !ids.has(there.id)) ids.set(there.id, here.id)
  })
}

export function pairSlideObjects(mine: Slide, other: Slide): ObjectPairs {
  const [a, b] = [objectFacts(mine), objectFacts(other)]
  const mates = new Map([...pairObjects(a, b)].map(([x, y]) => [y, x]))
  const ids = new Map<string, string>()
  for (const [there, here] of mates) pairIds(here.xml, there.xml, ids)
  return { mine: a, other: b, mates, ids }
}

/** Whether the objects both slides have lie over each other in another order */
export const stackedOtherwise = ({ other, mates }: ObjectPairs): boolean => {
  const places = other.flatMap((o) => mates.get(o)?.place ?? [])
  return places.some((p, i) => i > 0 && p < places[i - 1]!)
}

const raw = (xml: string, names: XmlNames): string =>
  xml.replace(
    /(\sr:\w+=")([^"]+)"/g,
    (_all, head: string, id: string) => `${head}${names.rel(id)}"`,
  )

function compareSlides(
  mine: { opened: OpenedPptx; slide: Slide },
  other: { opened: OpenedPptx; slide: Slide },
  slideNames: { mine: (path: string) => string; other: (path: string) => string },
): Pick<SlideComparison, 'objects' | 'aspects'> {
  const pairs = pairSlideObjects(mine.slide, other.slide)
  const names = {
    mine: namesOn(mine.opened, mine.slide, slideNames.mine, (id) => `#${id}`),
    other: namesOn(other.opened, other.slide, slideNames.other, (id) =>
      pairs.ids.has(id) ? `#${pairs.ids.get(id)}` : `other ${id}`,
    ),
  }
  const objects: ObjectChange[] = []
  const only = (o: ObjectFacts, side: 'mine' | 'other'): ObjectChange => ({
    kind: side === 'mine' ? 'removed' : 'added',
    [side]: o.place,
    [side === 'mine' ? 'sourceId' : 'otherId']: o.el.id,
    type: o.el.type,
    name: o.name,
    parts: [],
    ...(o.text ? { words: { mine: '', other: '', [side]: plainText(readXml(o.xml)[0]) } } : {}),
  })
  for (const o of pairs.other) {
    const m = pairs.mates.get(o)
    if (!m) objects.push(only(o, 'other'))
    else if (raw(m.xml, names.mine) !== raw(o.xml, names.other) || /Cxn\s/.test(o.xml)) {
      const change = objectChange(m, o, names)
      if (change) objects.push(change)
    }
  }
  const kept = new Set(pairs.mates.values())
  for (const m of pairs.mine) if (!kept.has(m)) objects.push(only(m, 'mine'))

  const aspects = aspectChanges({ ...mine, names: names.mine }, { ...other, names: names.other })
  if (stackedOtherwise(pairs)) aspects.push({ aspect: 'order' })
  return { objects, aspects }
}

export function designOf(opened: OpenedPptx): string {
  const { archive } = opened
  const slide = opened.deck.slides[0]
  if (!slide) return ''
  const { masterPath, themePath } = archive.resolveSlideChain(slide.path)
  const names: XmlNames = { rel: () => '', shape: () => '' }
  const theme = readXml((themePath && archive.readText(themePath)) || '')[0]
  const master = readXml((masterPath && archive.readText(masterPath)) || '')[0]
  return allSaid(
    [
      childNamed(theme, 'a:themeElements'),
      childNamed(master, 'p:cSld'),
      childNamed(master, 'p:txStyles'),
    ],
    names,
  )
}

/** Compares two open decks as they are now, unsaved edits included. */
export function compareDecks(mine: OpenedPptx, other: OpenedPptx): DeckComparison {
  const [a, b] = [factsOf(mine), factsOf(other)]
  const mates = pairSlides(a, b)
  const back = new Map([...mates].map(([m, o]) => [o, m]))
  const pathOf = new Map([...mates].map(([m, o]) => [o.slide.path, m.slide.path]))
  const slideNames = {
    mine: (path: string) => path,
    other: (path: string) => pathOf.get(path) ?? `other ${path}`,
  }
  const placeThere = new Map(b.map((s, i) => [s, i]))
  const placeHere = new Map(a.map((s, i) => [s, i]))
  const both = a.filter((s) => mates.has(s))
  const settled = inOrder(both.map((s) => placeThere.get(mates.get(s)!)!))

  const slides: SlideComparison[] = a.map((s, i) => {
    const mate = mates.get(s)
    if (!mate) return { mine: i, objects: [], aspects: [] }
    const moved = !settled.has(both.indexOf(s))
    return {
      mine: i,
      other: placeThere.get(mate)!,
      ...(moved ? { moved: true } : {}),
      ...compareSlides(
        { opened: mine, slide: s.slide },
        { opened: other, slide: mate.slide },
        slideNames,
      ),
    }
  })
  // each new one goes after the one it follows there
  let after = -1
  const added = new Map<number, SlideComparison[]>()
  b.forEach((s, i) => {
    const mate = back.get(s)
    if (mate) after = placeHere.get(mate)!
    else added.set(after, [...(added.get(after) ?? []), { other: i, objects: [], aspects: [] }])
  })
  return {
    slides: [...(added.get(-1) ?? []), ...slides.flatMap((s, i) => [s, ...(added.get(i) ?? [])])],
    size: mine.deck.size.cx !== other.deck.size.cx || mine.deck.size.cy !== other.deck.size.cy,
    design: designOf(mine) !== designOf(other),
  }
}
