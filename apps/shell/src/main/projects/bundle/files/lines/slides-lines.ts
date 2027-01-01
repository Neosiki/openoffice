/** Paragraphs and table rows of a PowerPoint file (.pptx), on its slides and in the notes */
import type { OfficeFile } from '../ooxml'
import { pagesOf, SLIDES } from '../slides'
import { isMerged, rowsOf, type Grid, type Reach } from './xml-grid'
import {
  around,
  attr,
  childOf,
  closeTag,
  escaped,
  inside,
  numberAttr,
  openTag,
  openTagWith,
  prefixOf,
  rawOf,
  rawWithout,
  tagInPlace,
  type Elem,
} from './xml-outline'
import type { LineRules, PartPlan } from './xml-rules'

const PLAIN = new Set(['a:p', 'a:r', 'a:t', 'a:br', 'a:tc', 'a:txBody'])
/** How something looks; what is in these is no content */
const LOOKS = new Set([
  'a:pPr',
  'a:rPr',
  'a:endParaRPr',
  'a:bodyPr',
  'a:lstStyle',
  'a:tcPr',
  'a:extLst',
])
const LINKS = new Set(['a:hlinkClick', 'a:hlinkMouseOver'])
const SHAPES = new Set(['p:sp'])

/** The look of a run under another name, as the line break and the end of a paragraph have it */
function lookAs(xml: string, look: Elem, name: string): string {
  const raw = rawWithout(xml, look, (child) => LINKS.has(child.name))
  const { length } = openTag(xml, look).match(/^<[^\s>]+/)![0]
  const end = /<\/[^<>]*>$/.exec(raw)?.[0].length ?? 0
  return `<${name}${raw.slice(length, raw.length - end)}${end > 0 ? `</${name}>` : ''}`
}

function paragraphLike(xml: string, like: Elem, text: string, keep: readonly Elem[] = []): string {
  const a = prefixOf(xml, like)
  const runs = like.children.filter(({ name }) => name === 'a:r')
  const run =
    runs.find((one) => {
      const own = childOf(one, 'a:t')
      return own && /\S/.test(xml.slice(own.opened, own.closes))
    }) ?? runs[0]
  const last = childOf(like, 'a:endParaRPr')
  const look = childOf(run, 'a:rPr') ?? (run ? undefined : last)
  const properties = childOf(like, 'a:pPr')
  const lookOf = (name: string) => (look ? lookAs(xml, look, `${a}${name}`) : '')
  const lines = text
    .split('\n')
    .map((line) => line && `<${a}r>${lookOf('rPr')}<${a}t>${escaped(line)}</${a}t></${a}r>`)
  return [
    openTag(xml, like),
    properties ? rawOf(xml, properties) : '',
    text && lines.join(`<${a}br>${lookOf('rPr')}</${a}br>`),
    ...keep.map((one) => rawOf(xml, one)),
    // without text, what is typed there later has this look
    text || keep.length > 0 ? '' : lookOf('endParaRPr'),
    closeTag(xml, like),
  ].join('')
}

function isPlain(xml: string, element: Elem): boolean {
  for (const { name } of inside(element, LOOKS)) {
    if (!PLAIN.has(name) && !LOOKS.has(name)) return false
  }
  return true
}

const isSet = (xml: string, cell: Elem, name: string) =>
  /^(?:1|true)$/.test(attr(xml, cell, name) ?? '')

const cellsOf = (row: Elem) => row.children.filter(({ name }) => name === 'a:tc')

/** The cells a wide one lies over, in the row beside it */
function besideOf(xml: string, cell: Elem): Elem[] {
  const cells = cellsOf(cell.parent!)
  const from = cells.indexOf(cell) + 1
  const next = cells.findIndex((one, n) => n >= from && !isSet(xml, one, 'hMerge'))
  return cells.slice(from, next < 0 ? cells.length : next)
}

function gridOf(xml: string, table: Elem): Grid {
  let above: Reach[] = []
  const rows = table.children
    .filter(({ name }) => name === 'a:tr')
    .map((row, n) => {
      const all = cellsOf(row)
      const reaches = all.map((cell, at) => {
        const from = isSet(xml, cell, 'vMerge') ? above[at] : undefined
        const reach = from ?? { origin: cell, first: n, last: n }
        reach.last = n
        return reach
      })
      above = reaches
      const cells = all
        .map((cell, at) => ({ cell, reach: reaches[at]!, isCovered: reaches[at]!.first < n }))
        .filter(({ cell }) => !isSet(xml, cell, 'hMerge'))
        .map((one, at) => ({ ...one, column: at + 1 }))
      return { row, cells }
    })
  return { table, rows }
}

/** A cell of a new row like another one; `goesOn`: the merged cell above takes it in */
function cellLike(xml: string, like: Elem, text: string, goesOn: boolean): string {
  const inner = like.children.map((part) => {
    if (part.name !== 'a:txBody') return rawOf(xml, part)
    const first = childOf(part, 'a:p')
    const looks = part.children
      .filter(({ name }) => name === 'a:bodyPr' || name === 'a:lstStyle')
      .map((one) => rawOf(xml, one))
    const paragraph = first ? paragraphLike(xml, first, text) : ''
    return `${openTag(xml, part)}${looks.join('')}${paragraph}${closeTag(xml, part)}`
  })
  const tag = openTagWith(xml, like, { id: null, rowSpan: null, vMerge: null })
  const own = goesOn ? `${tag.slice(0, -1)} vMerge="1">` : tag
  return `${own}${inner.join('')}${closeTag(xml, like)}`
}

/** A merged cell says in its first row how many it reaches over, and so do those beside it */
function settleReaches({ xml, part, edits }: PartPlan, table: PartPlan['tables'][number]) {
  const { grid, rows } = table
  const kept = new Set(rows.flatMap((one) => ('row' in one ? one.row : [])))
  for (const { cell, isCovered, reach } of grid.rows.flatMap(({ cells }) => cells)) {
    if (isCovered || !isMerged(reach) || !kept.has(cell.parent!)) continue
    const { length } = rowsOf(reach, rows)
    if (length === reach.last - reach.first + 1) continue
    for (const one of [cell, ...besideOf(xml, cell)]) {
      if (attr(xml, one, 'rowSpan') === undefined) continue
      const tag = tagInPlace(xml, one, { rowSpan: length > 1 ? String(length) : null })
      edits.splice({ part, start: one.start, end: one.opened }, tag)
    }
  }
}

/** The frame on the slide is as high as the rows of its table together */
function settleFrame({ xml, part, edits }: PartPlan, { grid, rows }: PartPlan['tables'][number]) {
  const heightOf = (row: Elem) => numberAttr(xml, row, 'h', 0)
  const now = rows.reduce((sum, one) => sum + heightOf('row' in one ? one.row : one.like), 0)
  const grown = now - grid.rows.reduce((sum, { row }) => sum + heightOf(row), 0)
  const frame = around(grid.table, new Set(['p:graphicFrame']))
  const size = childOf(childOf(frame ?? undefined, 'p:xfrm'), 'a:ext')
  if (!size || grown === 0) return
  const cy = String(numberAttr(xml, size, 'cy', 0) + grown)
  edits.splice({ part, start: size.start, end: size.opened }, tagInPlace(xml, size, { cy }))
}

/** An animation names the paragraphs it moves by their numbers in the shape */
function settleAnimations(plan: PartPlan, targets: readonly Elem[], body: Elem): void {
  const { xml, part, edits, added, removed, refuse } = plan
  /** for each old paragraph its new number, and where the ones made like it end */
  const places: { at: number; end: number; removedBy?: number }[] = []
  let at = 0
  for (const paragraph of body.children.filter(({ name }) => name === 'a:p')) {
    const removedBy = removed.get(paragraph)
    const end = at + (removedBy === undefined ? 1 : 0) + (added.get(paragraph) ?? 0)
    places.push({ at, end, removedBy })
    at = end
  }
  for (const target of targets) {
    const first = places[numberAttr(xml, target, 'st', 0)]
    const last = places[numberAttr(xml, target, 'end', 0)]
    if (!first || !last) continue
    const isOne = first === last
    // what moves one paragraph moves nothing when that is gone
    if (isOne && first.removedBy !== undefined) refuse(first.removedBy, 'holds-objects')
    const st = String(first.at)
    const end = String(isOne ? first.at : Math.max(first.at, last.end - 1))
    if (attr(xml, target, 'st') === st && attr(xml, target, 'end') === end) continue
    const tag = tagInPlace(xml, target, { st, end })
    edits.splice({ part, start: target.start, end: target.opened }, tag)
  }
}

function settleShapes(plan: PartPlan): void {
  const { xml, added, removed, isRepeat, outline } = plan
  const bodies = new Set(
    [...added.keys(), ...removed.keys()]
      .filter((paragraph) => !isRepeat(paragraph))
      .flatMap(({ parent }) => parent ?? []),
  )
  if (bodies.size === 0) return
  const targets = new Map<string, Elem[]>()
  for (const target of outline) {
    if (target.name !== 'p:pRg') continue
    const shape = around(target, new Set(['p:spTgt']))
    const id = (shape && attr(xml, shape, 'spid')) ?? ''
    targets.set(id, [...(targets.get(id) ?? []), target])
  }
  for (const body of bodies) {
    const shape = around(body, SHAPES)
    const named = shape?.children.find(({ name }) => name === 'p:cNvPr')
    const own = targets.get((named && attr(xml, named, 'id')) ?? '')
    if (own) settleAnimations(plan, own, body)
  }
}

/** A number for a row that no other row of the part has */
function newRowId(xml: string, was: string, ids: Set<string>): string {
  let id = Number(was) || 0
  do id = (id % 0xffffffff) + 1
  while (ids.has(String(id)) || xml.includes(`val="${id}"`))
  ids.add(String(id))
  return String(id)
}

export const SLIDES_LINES: LineRules<OfficeFile> = {
  format: SLIDES,
  stories: pagesOf,
  paragraph: 'a:p',
  table: 'a:tbl',
  row: 'a:tr',
  cell: 'a:tc',
  boxes: new Set(['p:txBody', 'p:sp']),
  apart: new Set(['p:txBody']),
  ways: new Set(['mc:Choice', 'mc:Fallback']),
  objects: new Set(['a:fld', 'm:oMath']),
  others: [
    'mc:AlternateContent',
    'a:txBody',
    'p:graphicFrame',
    'p:xfrm',
    'a:ext',
    'p:cNvPr',
    'p:spTgt',
    'p:pRg',
  ],

  placeOf: (_element, story) => story,
  gridOf,

  isPlain,
  paragraphsLike: (xml, like, texts) => ({
    xml: texts.map((text) => paragraphLike(xml, like, text)).join(''),
    drops: [],
  }),
  filled(xml, paragraph, text) {
    if (!isPlain(xml, paragraph)) return null
    return paragraphLike(
      xml,
      paragraph,
      text,
      paragraph.children.filter(({ name }) => name === 'a:endParaRPr'),
    )
  },
  rowLike(xml, like, cells, { ids, detailOf }) {
    const made = cells.flatMap(({ seen: { cell, reach }, text }) => {
      const goesOn = text === null
      const from = detailOf(goesOn ? cell : reach.origin)
      return [
        cellLike(xml, from, text ?? '', goesOn),
        ...besideOf(xml, from).map((one) => cellLike(xml, one, '', goesOn)),
      ]
    })
    // the number other programs know the row by has to be its own
    const numbered = like.children.flatMap((child) => {
      const id = [...inside(child)].find(({ name }) => name.endsWith(':rowId'))
      if (!id || child.name === 'a:tc') return []
      const tag = tagInPlace(xml, id, { val: newRowId(xml, attr(xml, id, 'val') ?? '', ids) })
      return [xml.slice(child.start, id.start) + tag + xml.slice(id.opened, child.end)]
    })
    return `${openTag(xml, like)}${made.join('')}${numbered.join('')}${closeTag(xml, like)}`
  },
  settle(plan) {
    for (const table of plan.tables) {
      settleReaches(plan, table)
      settleFrame(plan, table)
    }
    settleShapes(plan)
  },
}
