/** Links of cells that go elsewhere (wide-edits.ts): the file keeps them by cell. */
import {
  hyperlinkEditAt,
  recordHyperlinkEdit,
  recordStructuralOp,
  type EditJournal,
  type StructuralJournalOp,
} from './edit-journal'
import type { CellSpan } from './formula-runs'
import type { LineOp } from './line-changes'
import { commonCells, lostCells, movingCells, type CellMove } from './moved-cells'
import type { HyperlinkArea, LazyWorkbookState } from './univer-state'
import { fileHyperlinkAt } from './univer-sync'
import { fileRangeToScreenRange, fileToScreen } from './view-transform'

export interface CellLink {
  readonly row: number
  readonly column: number
  readonly target: string
}

type LinkState = Pick<LazyWorkbookState, 'hyperlinkTargets' | 'hyperlinkAreas' | 'editJournal'>

/**
 * The links in some ranges, with what the session made of them. One that covers
 * a range is a link of each of its cells: some of them may stay behind.
 */
export function linksIn(state: LinkState, sheetId: string, areas: readonly CellSpan[]): CellLink[] {
  const { hyperlinkTargets, hyperlinkAreas, editJournal } = state
  const keys = new Set([
    ...(hyperlinkTargets.get(sheetId)?.keys() ?? []),
    ...(editJournal.hyperlinks.get(sheetId)?.keys() ?? []),
  ])
  for (const link of hyperlinkAreas.get(sheetId)?.values() ?? []) {
    for (const area of areas) {
      const { startRow, endRow, startColumn, endColumn } = commonCells(link, area)
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          keys.add(`${row}:${column}`)
        }
      }
    }
  }
  return [...keys].flatMap((key) => {
    const [row = 0, column = 0] = key.split(':').map(Number)
    const inside = areas.some(
      ({ startRow, endRow, startColumn, endColumn }) =>
        row >= startRow && row <= endRow && column >= startColumn && column <= endColumn,
    )
    if (!inside) return []
    const edited = hyperlinkEditAt(editJournal, sheetId, row, column)
    const target = edited === undefined ? fileHyperlinkAt(state, sheetId, row, column) : edited
    return target ? [{ row, column, target }] : []
  })
}

function setLink(
  state: LinkState,
  sheetId: string,
  { row, column }: Pick<CellLink, 'row' | 'column'>,
  target: string | null,
): void {
  if ((fileHyperlinkAt(state, sheetId, row, column) ?? null) === target) {
    state.editJournal.hyperlinks.get(sheetId)?.delete(`${row}:${column}`)
  } else recordHyperlinkEdit(state.editJournal, sheetId, row, column, target)
}

/** Gives the cells of some ranges these links and no others. */
export function putLinks(
  state: LinkState,
  sheetId: string,
  areas: readonly CellSpan[],
  links: readonly CellLink[],
): void {
  for (const link of linksIn(state, sheetId, areas)) setLink(state, sheetId, link, null)
  for (const link of links) setLink(state, sheetId, link, link.target)
}

/** By session and sheet: whether its sorts are saved as reorders of the file. */
const reordered = new WeakMap<EditJournal, Map<string, boolean>>()

/**
 * Links of the cells a sort put in another row (Univer's own reorder-range):
 * `from` names, for each row of the area, the row its cells came from. The
 * save writes those cells by value. Where the file has links it also reorders
 * its own cells first, and each link goes along as it is, with its tooltip and
 * its place in the page. As edits they would lose both, and a save takes no
 * more than 1,000 of those.
 *
 * An undo takes back the reorder of its sort, whatever became of the links in
 * between: what the first sort of a sheet finds goes for all that follow.
 * Call it before the cells are journaled: their entries move along.
 */
export function sortLinks(
  state: LinkState,
  sheetId: string,
  area: CellSpan,
  from: readonly number[],
): void {
  const { editJournal, hyperlinkTargets, hyperlinkAreas } = state
  const targets = hyperlinkTargets.get(sheetId)
  const ranged = hyperlinkAreas.get(sheetId)
  let sheets = reordered.get(editJournal)
  if (!sheets) reordered.set(editJournal, (sheets = new Map()))
  let reorders = sheets.get(sheetId)
  if (reorders === undefined) {
    sheets.set(sheetId, (reorders = (targets?.size ?? 0) > 0))
    // Those that cover a range are found by their areas, and stay in place.
    for (const key of ranged?.keys() ?? []) targets?.delete(key)
  }

  const { startRow, endRow, startColumn, endColumn } = area
  const now = new Map(from.map((source, at) => [source, startRow + at]))
  const rowOf = (row: number, column: number): number =>
    column >= startColumn && column <= endColumn ? (now.get(row) ?? row) : row
  const links = linksIn(state, sheetId, [area]).map((link) => ({
    ...link,
    row: rowOf(link.row, link.column),
  }))
  if (reorders) {
    const span = { startRow, endRow, startColumn, endColumn }
    recordStructuralOp(editJournal, sheetId, { kind: 'reorder-rows', area: span, from })
    const moved = [...(targets ?? [])].map(([key, target]) => {
      const [row = 0, column = 0] = key.split(':').map(Number)
      return [`${rowOf(row, column)}:${column}`, target] as const
    })
    targets?.clear()
    for (const [key, target] of moved) targets?.set(key, target)
  }
  // The cells of a link that covers a range take their part along as edits.
  putLinks(state, sheetId, [area], links)
  if (!reorders || !ranged?.size) return
  const edits = editJournal.hyperlinks.get(sheetId)
  for (const [key, target] of edits ?? []) {
    const [row = 0, column = 0] = key.split(':').map(Number)
    if (target === null && fileHyperlinkAt(state, sheetId, row, column) === undefined) {
      edits?.delete(key)
    }
  }
  // Another link that came to such a cell takes it out of the range.
  for (const { row, column, target } of links) {
    if (!targets?.has(`${row}:${column}`)) continue
    const cell = { startRow: row, endRow: row, startColumn: column, endColumn: column }
    if ([...ranged.values()].some((link) => crosses(link, cell))) {
      recordHyperlinkEdit(editJournal, sheetId, row, column, target)
    }
  }
}

const crosses = (a: CellSpan, b: CellSpan): boolean =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

type SheetLinks = readonly [ReadonlyMap<string, string>, ReadonlyMap<string, HyperlinkArea>]
/** What the file links of a sheet were before lines were deleted, for the undo. */
const beforeRemoval = new WeakMap<LineOp, SheetLinks>()

/**
 * The file links of a sheet after rows or columns came, went or moved: they
 * are kept by where their cells are on screen. The save shifts those of the
 * file itself, so nothing is journaled. `undone`: the removal `op` takes back.
 */
export function shiftLinks(
  { hyperlinkTargets, hyperlinkAreas }: LinkState,
  sheetId: string,
  op: LineOp,
  undone?: StructuralJournalOp,
): void {
  const targets = hyperlinkTargets.get(sheetId)
  if (!targets) return
  const areas = hyperlinkAreas.get(sheetId) ?? new Map<string, HyperlinkArea>()
  if (op.kind.startsWith('remove')) beforeRemoval.set(op, [targets, areas])
  const back = undone && beforeRemoval.get(undone as LineOp)
  if (back) {
    hyperlinkTargets.set(sheetId, new Map(back[0]))
    hyperlinkAreas.set(sheetId, new Map(back[1]))
    return
  }
  const places = [...targets].flatMap(([key, target]) => {
    const [row = 0, column = 0] = key.split(':').map(Number)
    const place = [fileToScreen([op], 'row', row), fileToScreen([op], 'column', column)]
    return place.includes(null) ? [] : [[place.join(':'), target] as const]
  })
  const spans = [...areas.values()].flatMap((link) => {
    const span = fileRangeToScreenRange([op], link)
    if (!span) return []
    return [[`${span.startRow}:${span.startColumn}`, { ...span, target: link.target }] as const]
  })
  hyperlinkTargets.set(sheetId, new Map(places))
  hyperlinkAreas.set(sheetId, new Map(spans))
}

/** Links go with their cells, and the ones they come to have none left. */
export function moveLinks(state: LinkState, move: CellMove, fromId: string, toId: string): void {
  const lost = lostCells(move)
  const moving = linksIn(state, fromId, [movingCells(move)])
  putLinks(state, fromId, [movingCells(move)], [])
  if (lost) putLinks(state, toId, [lost], [])
  for (const { row, column, target } of moving) {
    setLink(state, toId, { row: row + move.down, column: column + move.right }, target)
  }
}
