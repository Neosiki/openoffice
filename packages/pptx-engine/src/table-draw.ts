/**
 * The pen and the eraser of a table, doing what they do in PowerPoint (measured there). A line drawn
 * divides the cells it passes, and only those, where it was drawn, and is there in the pen; one drawn
 * along a line of the table only gives that the pen. The eraser joins the cells on both sides of the
 * line it goes over; where they do not make a rectangle the line alone goes.
 */
import { tableBordersXml, type TableBorderPen, type TableBorderPreset } from './table-borders'
import { gridSize, openTableGrid, tcFlag, tcNumber, type GridRow } from './table-split'

export interface TableLineOp {
  tool: 'pen' | 'eraser'
  /** what the line parts: 'cols' for one that goes down, 'rows' for one that goes across */
  axis: 'cols' | 'rows'
  /** where it is, from the first column or row as the file has them (EMU) */
  at: number
  /** the stretch it goes along, measured the same way */
  from: number
  to: number
  /** a line of the table this close is the one meant */
  near?: number
  /** the rows as they are drawn */
  rowHeights?: number[]
  pen?: TableBorderPen
}

interface Range {
  row: number
  col: number
  row2: number
  col2: number
}

/** Nobody sees one point: a line of the table this close is always the same line */
const NEAR = 12700

/** The cell the grid cell (r, c) belongs to */
function ownerAt(table: readonly GridRow[], r: number, c: number): Range {
  let [row, col] = [r, c]
  while (col > 0 && tcFlag(table[row]!.tcs[col]!, 'hMerge')) col--
  while (row > 0 && tcFlag(table[row]!.tcs[col]!, 'vMerge')) row--
  const tc = table[row]!.tcs[col]!
  return {
    row,
    col,
    row2: row + (tcNumber(tc, 'rowSpan') || 1) - 1,
    col2: col + (tcNumber(tc, 'gridSpan') || 1) - 1,
  }
}

const keyOf = (cell: Range) => `${cell.row},${cell.col}`
const areaOf = (r: Range) => (r.row2 - r.row + 1) * (r.col2 - r.col + 1)

/** Cells that hang together over the line, each group with the rectangle around it */
function groupsOf(pairs: ReadonlyArray<readonly [Range, Range]>) {
  const groups: Array<Map<string, Range>> = []
  for (const pair of pairs) {
    const mine = new Map(pair.map((cell) => [keyOf(cell), cell]))
    for (let i = groups.length - 1; i >= 0; i--) {
      if (![...mine.keys()].some((key) => groups[i]!.has(key))) continue
      for (const [key, cell] of groups.splice(i, 1)[0]!) mine.set(key, cell)
    }
    groups.push(mine)
  }
  return groups.map((group) => {
    const cells = [...group.values()]
    const around: Range = {
      row: Math.min(...cells.map((c) => c.row)),
      col: Math.min(...cells.map((c) => c.col)),
      row2: Math.max(...cells.map((c) => c.row2)),
      col2: Math.max(...cells.map((c) => c.col2)),
    }
    const whole = cells.reduce((sum, c) => sum + areaOf(c), 0) === areaOf(around)
    return { around, whole }
  })
}

/** The table's XML with the line drawn or erased; null when there is nothing to do. */
export function tableLineXml(
  xml: string,
  op: TableLineOp,
  merge: (xml: string, range: Range) => string | null,
): string | null {
  const grid = openTableGrid(xml, op.rowHeights)
  if (!grid) return null
  const { gridCols, table, heights } = grid
  const down = op.axis === 'cols'
  const near = Math.max(op.near ?? 0, NEAR)
  const widths = gridCols.map((col) => gridSize(col, 'w'))
  const [across, along] = down ? [widths, heights] : [heights, widths]

  // the line of the table it is on, if there is one
  const lines = [0]
  for (const size of across) lines.push(lines.at(-1)! + size)
  let line = 0
  lines.forEach((pos, i) => {
    if (Math.abs(pos - op.at) < Math.abs(lines[line]! - op.at)) line = i
  })
  const isNew = Math.abs(lines[line]! - op.at) > near
  if (isNew && (op.tool === 'eraser' || op.at < 0 || op.at > lines.at(-1)!)) return null

  // the rows (or columns) it goes past; one it only just reaches into is not meant
  const [from, to] = [Math.min(op.from, op.to), Math.max(op.from, op.to)]
  const passed: number[] = []
  let holds = -1
  let start = 0
  along.forEach((size, i) => {
    if (Math.min(to, start + size) - Math.max(from, start) > near) passed.push(i)
    if ((from + to) / 2 >= start) holds = i
    start += size
  })
  if (!passed.length) {
    if (holds < 0 || from > start + near) return null
    passed.push(holds)
  }

  if (isNew) {
    const over = lines.findIndex((pos) => pos > op.at) - 1
    const first = Math.round(op.at - lines[over]!)
    if (down) grid.cutColumn(over, first)
    else grid.cutRow(over, first)
    line = over + 1
  }
  const count = across.length + (isNew ? 1 : 0)
  const at = (i: number, side: number) => (down ? ownerAt(table, i, side) : ownerAt(table, side, i))
  const sidesAt = (i: number) =>
    [line > 0 ? at(i, line - 1) : null, line < count ? at(i, line) : null] as const

  if (op.tool === 'eraser') {
    const pairs = passed
      .map(sidesAt)
      .filter((s): s is readonly [Range, Range] => !!s[0] && !!s[1] && keyOf(s[0]) !== keyOf(s[1]))
    let out = xml
    for (const { around, whole } of groupsOf(pairs))
      if (whole) out = merge(out, around) ?? out
      else out = ruled(out, pairsIn(pairs, around), { dash: 'none' })
    return out === xml ? null : out
  }

  for (const i of passed) {
    const cell = at(i, Math.min(line, count - 1))
    const [first, last] = down ? [cell.col, cell.col2] : [cell.row, cell.row2]
    if (first >= line || last < line) continue
    const parted = [line - first, last - line + 1]
    const rest = [down ? cell.row2 - cell.row + 1 : cell.col2 - cell.col + 1]
    if (down) grid.share(cell.row, cell.col, rest, parted)
    else grid.share(cell.row, cell.col, parted, rest)
  }
  const out = grid.close()
  return out && ruled(out, passed.map(sidesAt), op.pen ?? {})

  /** The line between the cells of each pair in the pen: on the shorter of the two, which is all of it */
  function ruled(
    from: string,
    pairs: ReadonlyArray<readonly [Range | null, Range | null]>,
    pen: TableBorderPen,
  ): string {
    const rtl = /<a:tblPr\b[^>]*\srtl="(?:1|true)"/i.test(from)
    const [end, begin]: TableBorderPreset[] = down
      ? rtl
        ? ['left', 'right']
        : ['right', 'left']
      : ['bottom', 'top']
    const long = (cell: Range) => (down ? cell.row2 - cell.row : cell.col2 - cell.col)
    const before = new Map<string, Range>()
    const after = new Map<string, Range>()
    for (const [a, b] of pairs)
      if (a && (!b || long(a) <= long(b))) before.set(keyOf(a), a)
      else if (b) after.set(keyOf(b), b)
    let out = from
    if (before.size) out = tableBordersXml(out, end!, pen, { cells: [...before.values()] })
    if (after.size) out = tableBordersXml(out, begin!, pen, { cells: [...after.values()] })
    return out
  }
}

const pairsIn = (pairs: ReadonlyArray<readonly [Range, Range]>, around: Range) =>
  pairs.filter(
    ([a]) =>
      a.row >= around.row && a.row2 <= around.row2 && a.col >= around.col && a.col2 <= around.col2,
  )
