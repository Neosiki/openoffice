/**
 * The border commands of a table, written the way PowerPoint for Windows writes them (measured
 * there). A line goes on the side of the cells picked and on the sides of the cells across that
 * face it: whichever of the two has the word (see table-lines.ts), it is drawn. A cell keeps the
 * width of a line that is taken away.
 */
import { schemeClrNodeXml, type SchemeColorSpec } from './scheme-color'
import { tableRowGridCols } from './table-grid'

const PRESETS = [
  'none',
  'all',
  'outside',
  'inside',
  'top',
  'bottom',
  'left',
  'right',
  'insideH',
  'insideV',
  'diagonalDown',
  'diagonalUp',
] as const
export type TableBorderPreset = (typeof PRESETS)[number]
export const isTableBorderPreset = (v: unknown): v is TableBorderPreset =>
  PRESETS.includes(v as TableBorderPreset)

/** What the lines are drawn with. PowerPoint's pen as it opens: 1 pt, solid, the theme's text color. */
export interface TableBorderPen {
  /** #RRGGBB */
  color?: string
  /** A color of the theme, which the lines follow (instead of color) */
  scheme?: SchemeColorSpec
  widthEmu?: number
  /** a:prstDash val; 'none' takes lines away */
  dash?: string
}

type Side = 'l' | 'r' | 't' | 'b'
type Line = Side | 'down' | 'up'
/** in the order the schema has them */
const TAGS: Record<Line, string> = {
  l: 'lnL',
  r: 'lnR',
  t: 'lnT',
  b: 'lnB',
  down: 'lnTlToBr',
  up: 'lnBlToTr',
}
const LINES = Object.keys(TAGS) as Line[]
const FACING = { l: 'r', r: 'l', t: 'b', b: 't' } as const
const LINE_RE = /<a:(lnL|lnR|lnT|lnB|lnTlToBr|lnBlToTr)((?:\s[^>]*?)?)(?:\/>|>[\s\S]*?<\/a:\1>)\s*/g

interface Cell {
  start: number
  end: number
  xml: string
  row: number
  /** which a:tc of its row it is */
  tc: number
  col: number
  rows: number
  cols: number
  covered: boolean
}

function cellsOf(xml: string): Cell[] {
  const out: Cell[] = []
  let row = 0
  for (const tr of xml.matchAll(/<a:tr(?:\s[^>]*)?>[\s\S]*?<\/a:tr>/g)) {
    const tcs = [...tr[0].matchAll(/<a:tc(\s[^>]*?)?(?:\/>|>[\s\S]*?<\/a:tc>)/g)]
    const attr = (attrs: string | undefined, name: string) =>
      new RegExp(`\\s${name}="([^"]*)"`).exec(attrs ?? '')?.[1]
    const read = tcs.map(({ 1: attrs }) => ({
      gridSpan: Number(attr(attrs, 'gridSpan')) || 1,
      rowSpan: Number(attr(attrs, 'rowSpan')) || 1,
      merged: ['hMerge', 'vMerge'].some((name) => /^(1|true)$/i.test(attr(attrs, name) ?? '')),
    }))
    const cols = tableRowGridCols(read)
    tcs.forEach((m, tc) => {
      const start = tr.index + m.index
      out.push({
        start,
        end: start + m[0].length,
        xml: m[0],
        row,
        tc,
        col: cols[tc]!,
        rows: read[tc]!.rowSpan,
        cols: read[tc]!.gridSpan,
        covered: read[tc]!.merged,
      })
    })
    row++
  }
  return out
}

const drawn = (
  tag: string,
  { color, scheme, widthEmu = 12700, dash = 'solid' }: TableBorderPen,
): string =>
  `<a:${tag} w="${Math.round(widthEmu)}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill>` +
  (color
    ? `<a:srgbClr val="${color.replace('#', '').toUpperCase()}"/>`
    : schemeClrNodeXml(scheme ?? { scheme: 'tx1' })) +
  `</a:solidFill><a:prstDash val="${dash}"/><a:round/>` +
  `<a:headEnd type="none" w="med" len="med"/><a:tailEnd type="none" w="med" len="med"/></a:${tag}>`

const TC_PR = /<a:tcPr((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/a:tcPr>)/

/** The lines a cell says something of, by their tag: the whole element and its attributes. */
function own(tc: string): Map<string, { xml: string; attrs: string }> {
  const lines = (TC_PR.exec(tc)?.[2] ?? '').matchAll(LINE_RE)
  return new Map([...lines].map((m) => [m[1]!, { xml: m[0].trim(), attrs: m[2]! }]))
}

function withLines(tc: string, changed: ReadonlyMap<Line, string>): string {
  const lines = own(tc)
  const all = LINES.map((line) => changed.get(line) ?? lines.get(TAGS[line])?.xml ?? '').join('')
  const pr = TC_PR.exec(tc)
  if (pr) {
    const next = `<a:tcPr${pr[1]}>${all}${(pr[2] ?? '').replace(LINE_RE, '')}</a:tcPr>`
    return tc.slice(0, pr.index) + next + tc.slice(pr.index + pr[0].length)
  }
  return tc.endsWith('</a:tc>')
    ? tc.replace(/<\/a:tc>$/, `<a:tcPr>${all}</a:tcPr></a:tc>`)
    : tc.replace(/\/>$/, `><a:tcPr>${all}</a:tcPr></a:tc>`)
}

/**
 * The table with one of the border commands done on the cells given (as row and a:tc index; all of
 * them when left out). With `toggle`, a command whose lines are all there as the pen has them takes
 * them away. The same XML when there is nothing to do, as with the inside of one cell.
 */
export function tableBordersXml(
  xml: string,
  preset: TableBorderPreset,
  pen: TableBorderPen = {},
  { cells, toggle }: { cells?: ReadonlyArray<{ row: number; col: number }>; toggle?: boolean } = {},
): string {
  const all = cellsOf(xml)
  const at: Cell[][] = []
  for (const cell of all) {
    if (cell.covered) continue
    for (let r = cell.row; r < cell.row + cell.rows; r++)
      for (let c = cell.col; c < cell.col + cell.cols; c++) (at[r] ??= [])[c] = cell
  }
  const wanted = cells && new Set(cells.map(({ row, col }) => `${row},${col}`))
  const picked = new Set(
    all
      .filter((cell) => !wanted || wanted.has(`${cell.row},${cell.tc}`))
      .map((cell) => at[cell.row]?.[cell.col] ?? cell),
  )
  // what is left and right in the file is the other way round in a table from right to left
  const rtl = /<a:tblPr\b[^>]*\srtl="(?:1|true)"/i.test(xml)
  const seen = rtl
    ? ({ left: 'r', right: 'l', diagonalDown: 'up', diagonalUp: 'down' } as const)
    : ({ left: 'l', right: 'r', diagonalDown: 'down', diagonalUp: 'up' } as const)

  const across = (cell: Cell, side: Side): Set<Cell> => {
    const found: Array<Cell | undefined> = []
    if (side === 't' || side === 'b') {
      const r = side === 't' ? cell.row - 1 : cell.row + cell.rows
      for (let c = cell.col; c < cell.col + cell.cols; c++) found.push(at[r]?.[c])
    } else {
      const c = side === 'l' ? cell.col - 1 : cell.col + cell.cols
      for (let r = cell.row; r < cell.row + cell.rows; r++) found.push(at[r]?.[c])
    }
    return new Set(found.filter((c): c is Cell => !!c))
  }
  const takes = (side: Side, inner: boolean): boolean => {
    switch (preset) {
      case 'none':
      case 'all':
        return true
      case 'outside':
        return !inner
      case 'inside':
        return inner
      case 'insideH':
        return inner && (side === 't' || side === 'b')
      case 'insideV':
        return inner && (side === 'l' || side === 'r')
      case 'top':
        return !inner && side === 't'
      case 'bottom':
        return !inner && side === 'b'
      case 'left':
      case 'right':
        return !inner && side === seen[preset]
      default:
        return false
    }
  }

  const targets = new Map<Cell, Set<Line>>()
  const add = (cell: Cell, line: Line) =>
    targets.set(cell, (targets.get(cell) ?? new Set<Line>()).add(line))
  for (const cell of picked) {
    if (preset === 'diagonalDown' || preset === 'diagonalUp') add(cell, seen[preset])
    if (preset === 'none') (['down', 'up'] as const).forEach((line) => add(cell, line))
    for (const side of ['l', 'r', 't', 'b'] as const) {
      const others = across(cell, side)
      const inner = others.size > 0 && [...others].every((other) => picked.has(other))
      if (!takes(side, inner)) continue
      add(cell, side)
      for (const other of others) add(other, FACING[side])
    }
  }

  const there = ([cell, lines]: [Cell, Set<Line>]) => {
    const now = own(cell.xml)
    return [...lines].every((line) => now.get(TAGS[line])?.xml === drawn(TAGS[line], pen))
  }
  const away =
    preset === 'none' ||
    pen.dash === 'none' ||
    (toggle === true && [...targets].filter(([cell]) => picked.has(cell)).every(there))

  let out = ''
  let from = 0
  for (const cell of [...targets.keys()].sort((a, b) => a.start - b.start)) {
    const now = own(cell.xml)
    const lines = [...targets.get(cell)!].map((line): [Line, string] => {
      const tag = TAGS[line]
      const attrs = now.get(tag)?.attrs ?? ' w="12700" cmpd="sng"'
      return [line, away ? `<a:${tag}${attrs}><a:noFill/></a:${tag}>` : drawn(tag, pen)]
    })
    out += xml.slice(from, cell.start) + withLines(cell.xml, new Map(lines))
    from = cell.end
  }
  return out + xml.slice(from)
}
