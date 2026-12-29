/**
 * Split Cells: divide table cells into a grid of equal columns and rows, the way
 * PowerPoint writes it. A line it takes that the table does not have divides a
 * grid column, and every other cell crossing that column spans the pieces
 * (gridSpan + hMerge); rows likewise (rowSpan + vMerge). A merged cell is divided
 * as evenly as any other: the lines of the cells it was made of count for nothing.
 * The table keeps its size.
 */
import { emptiedCell } from './table-cell-text'

export interface GridRow {
  open: string
  tcs: string[]
  tail: string
}

export interface SplitCellRef {
  row: number
  col: number
}

/** PowerPoint's table limit */
const MAX_GRID = 75

const MERGE_ATTRS = ['gridSpan', 'rowSpan', 'hMerge', 'vMerge'] as const
const TC_OPEN = /^<a:tc(\s[^>]*)?>/

export const tcNumber = (tc: string, name: string): number => {
  const m = new RegExp(`\\s${name}="(\\d+)"`).exec(TC_OPEN.exec(tc)?.[0] ?? '')
  return m ? Number(m[1]) : 0
}
export const tcFlag = (tc: string, name: string): boolean =>
  new RegExp(`\\s${name}="(?:1|true)"`).test(TC_OPEN.exec(tc)?.[0] ?? '')

function setAttr(tc: string, name: string, val: number | null): string {
  return tc.replace(TC_OPEN, (open) => {
    const cleaned = open.replace(new RegExp(`\\s${name}="[^"]*"`), '')
    return val == null ? cleaned : cleaned.replace(/^<a:tc/, `<a:tc ${name}="${val}"`)
  })
}

const bare = (tc: string): string => MERGE_ATTRS.reduce((x, name) => setAttr(x, name, null), tc)

/** A line of the table this close (EMU) to where one is due serves: nobody sees one point */
const NEAR = 12700

/**
 * Divides `count` neighbouring grid columns (or rows) into `parts` of the same size: `cut` splits
 * the i-th of them where no line is. Returns how many each part has in the end.
 */
function divide(
  count: number,
  parts: number,
  sizeAt: (i: number) => number,
  cut: (i: number, first: number) => void,
): number[] {
  let total = 0
  for (let i = 0; i < count; i++) total += sizeAt(i)
  const out: number[] = []
  let i = 0
  let gone = 0
  let begun = 0
  for (let k = 1; k < parts; k++) {
    const due = (total * k) / parts
    while (gone + sizeAt(i) < due - NEAR) gone += sizeAt(i++)
    if (gone + sizeAt(i) > due + NEAR) {
      cut(i, Math.round(due - gone))
      count++
    }
    gone += sizeAt(i++)
    out.push(i - begun)
    begun = i
  }
  return [...out, count - begun]
}

const setSize = (open: string, attr: 'w' | 'h', val: number): string =>
  new RegExp(`\\s${attr}="[^"]*"`).test(open)
    ? open.replace(new RegExp(`(\\s${attr}=")[^"]*"`), `$1${val}"`)
    : open.replace(/^<a:(gridCol|tr)/, `<a:$1 ${attr}="${val}"`)

export const gridSize = (open: string, attr: 'w' | 'h'): number =>
  Number(new RegExp(`\\s${attr}="(\\d+)"`).exec(open)?.[1] ?? 0)

/** A table taken apart into the cells of its grid, to be cut and put together again */
export interface TableGrid {
  /** the a:gridCol elements */
  gridCols: string[]
  /** every row with one a:tc for each grid column */
  table: GridRow[]
  /** the rows as they are drawn (EMU) */
  heights: number[]
  /** Column c becomes two, the first of them `first` wide; the cells there span both */
  cutColumn: (c: number, first: number) => void
  /** Row r becomes two, the first of them `first` high; the cells there span both */
  cutRow: (r: number, first: number) => void
  /** The block of grid cells of the cell at (r0, c0) goes to new cells of these spans; its text stays in the first */
  share: (r0: number, c0: number, rowSpans: number[], colSpans: number[]) => void
  /** null past PowerPoint's size limit */
  close: () => string | null
}

/**
 * `drawnHeights` are the rows as they are drawn (EMU): the text of a row can make it
 * higher than the file says, and it is what is seen that is divided.
 * Null when the table is not a full grid.
 */
export function openTableGrid(
  xml: string,
  drawnHeights: readonly number[] = [],
  onCut: (axis: 'cols' | 'rows', at: number) => void = () => {},
): TableGrid | null {
  const gridM = /<a:tblGrid(?:\s[^>]*)?>([\s\S]*?)<\/a:tblGrid>/.exec(xml)
  const firstTr = xml.search(/<a:tr[\s>]/)
  const lastTr = xml.lastIndexOf('</a:tr>')
  if (!gridM || firstTr < 0 || lastTr < firstTr) return null
  const gridCols = gridM[1]!.match(/<a:gridCol\b[^>]*?(?:\/>|>[\s\S]*?<\/a:gridCol>)/g) ?? []
  const table: GridRow[] = []
  const rowsEnd = lastTr + '</a:tr>'.length
  for (const m of xml.slice(firstTr, rowsEnd).matchAll(/<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/g)) {
    const inner = m[1]!
    const tcs = inner.match(/<a:tc(?:\s[^>]*)?>[\s\S]*?<\/a:tc>/g) ?? []
    if (tcs.length !== gridCols.length) return null
    const lastTc = inner.lastIndexOf('</a:tc>')
    table.push({
      open: /^<a:tr(?:\s[^>]*)?>/.exec(m[0])![0],
      tcs,
      tail: lastTc < 0 ? '' : inner.slice(lastTc + '</a:tc>'.length),
    })
  }
  if (!table.length || !gridCols.length) return null

  const heights = table.map((row, r) => Math.round(drawnHeights[r] ?? gridSize(row.open, 'h')))

  /** Column c becomes two, the first of them `first` wide */
  const cutColumn = (c: number, first: number) => {
    const w = gridSize(gridCols[c]!, 'w')
    gridCols[c] = setSize(gridCols[c]!, 'w', first)
    gridCols.splice(c + 1, 0, `<a:gridCol w="${w - first}"/>`)
    for (const row of table) {
      const here = row.tcs[c]!
      let oc = c
      while (oc > 0 && tcFlag(row.tcs[oc]!, 'hMerge')) oc--
      row.tcs[oc] = setAttr(row.tcs[oc]!, 'gridSpan', (tcNumber(row.tcs[oc]!, 'gridSpan') || 1) + 1)
      let covered = setAttr(bare(emptiedCell(here)), 'hMerge', 1)
      if (tcFlag(here, 'vMerge')) covered = setAttr(covered, 'vMerge', 1)
      if (tcNumber(here, 'rowSpan') > 1)
        covered = setAttr(covered, 'rowSpan', tcNumber(here, 'rowSpan'))
      row.tcs.splice(c + 1, 0, covered)
    }
    onCut('cols', c)
  }

  /** Row r becomes two, the first of them `first` high */
  const cutRow = (r: number, first: number) => {
    const row = table[r]!
    const below = row.tcs.map((here, c) => {
      let or = r
      while (or > 0 && tcFlag(table[or]!.tcs[c]!, 'vMerge')) or--
      const top = table[or]!.tcs[c]!
      table[or]!.tcs[c] = setAttr(top, 'rowSpan', (tcNumber(top, 'rowSpan') || 1) + 1)
      let covered = setAttr(bare(emptiedCell(here)), 'vMerge', 1)
      if (tcFlag(here, 'hMerge')) covered = setAttr(covered, 'hMerge', 1)
      if (tcNumber(here, 'gridSpan') > 1)
        covered = setAttr(covered, 'gridSpan', tcNumber(here, 'gridSpan'))
      return covered
    })
    const rest = heights[r]! - first
    row.open = setSize(row.open, 'h', first)
    table.splice(r + 1, 0, { open: `<a:tr h="${rest}">`, tcs: below, tail: '' })
    heights.splice(r, 1, first, rest)
    onCut('rows', r)
  }

  const share = (r0: number, c0: number, rowSpans: number[], colSpans: number[]) => {
    const twin = bare(emptiedCell(table[r0]!.tcs[c0]!))
    let rr = r0
    for (const rs of rowSpans) {
      let cc = c0
      for (const cs of colSpans) {
        for (let dr = 0; dr < rs; dr++) {
          for (let dc = 0; dc < cs; dc++) {
            // every new cell looks like the one it is a part of
            const own = !dr && !dc && (rr !== r0 || cc !== c0)
            let tc = own ? twin : bare(table[rr + dr]!.tcs[cc + dc]!)
            if (!dr && !dc) {
              if (cs > 1) tc = setAttr(tc, 'gridSpan', cs)
              if (rs > 1) tc = setAttr(tc, 'rowSpan', rs)
            } else {
              if (dc) tc = setAttr(tc, 'hMerge', 1)
              if (dr) tc = setAttr(tc, 'vMerge', 1)
              if (!dr && rs > 1) tc = setAttr(tc, 'rowSpan', rs)
              if (!dc && cs > 1) tc = setAttr(tc, 'gridSpan', cs)
            }
            table[rr + dr]!.tcs[cc + dc] = tc
          }
        }
        cc += cs
      }
      rr += rs
    }
  }

  const close = (): string | null => {
    if (gridCols.length > MAX_GRID || table.length > MAX_GRID) return null
    const gridStart = gridM.index + gridM[0].indexOf('>') + 1
    const gridEnd = gridM.index + gridM[0].length - '</a:tblGrid>'.length
    return (
      xml.slice(0, gridStart) +
      gridCols.join('') +
      xml.slice(gridEnd, firstTr) +
      table.map((row) => `${row.open}${row.tcs.join('')}${row.tail}</a:tr>`).join('') +
      xml.slice(rowsEnd)
    )
  }

  return { gridCols, table, heights, cutColumn, cutRow, share, close }
}

/**
 * Split each cell given into `cols` × `rows` cells; the text stays in the first.
 * Null when the table is not a full grid, a cell given is covered by a merge,
 * nothing would change, or the table would pass PowerPoint's size limit.
 */
export function splitTableCellsXml(
  xml: string,
  cells: readonly SplitCellRef[],
  cols: number,
  rows: number,
  drawnHeights: readonly number[] = [],
): string | null {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) return null
  const seen = new Set<string>()
  const targets = cells
    .filter((c) => !seen.has(`${c.row},${c.col}`) && !!seen.add(`${c.row},${c.col}`))
    .map((c) => ({ ...c }))
    .sort((a, b) => a.row - b.row || a.col - b.col)
  if (!targets.length) return null
  const grid = openTableGrid(xml, drawnHeights, (axis, at) => {
    const key = axis === 'cols' ? 'col' : 'row'
    for (const target of targets) if (target[key] > at) target[key]++
  })
  if (!grid) return null
  const { gridCols, table, heights, cutColumn, cutRow, share, close } = grid

  if (cols === 1 && rows === 1) return null
  for (const target of targets) {
    const { row: r0, col: c0 } = target
    const origin = table[r0]?.tcs[c0]
    if (!origin || tcFlag(origin, 'hMerge') || tcFlag(origin, 'vMerge')) return null
    const colSpans = divide(
      tcNumber(origin, 'gridSpan') || 1,
      cols,
      (i) => gridSize(gridCols[c0 + i]!, 'w'),
      (i, first) => cutColumn(c0 + i, first),
    )
    const rowSpans = divide(
      tcNumber(origin, 'rowSpan') || 1,
      rows,
      (i) => heights[r0 + i]!,
      (i, first) => cutRow(r0 + i, first),
    )
    share(r0, c0, rowSpans, colSpans)
  }
  return close()
}
