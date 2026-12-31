/** Links of cells that go elsewhere (wide-edits.ts): the file keeps them by cell. */
import { hyperlinkEditAt, recordHyperlinkEdit } from './edit-journal'
import type { CellSpan } from './formula-runs'
import { commonCells, lostCells, movingCells, type CellMove } from './moved-cells'
import type { LazyWorkbookState } from './univer-state'
import { fileHyperlinkAt } from './univer-sync'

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

/**
 * Links of the cells a sort put in another row (Univer's own reorder-range,
 * whose save writes the sorted cells by value rather than as a reorder of the
 * file): `now` gives the row each row of the area came to. A link goes with
 * its cell; one that covers a range stays where it is, as the save leaves it
 * (xlsx-reorder.ts).
 */
export function sortLinks(
  state: LinkState,
  sheetId: string,
  area: CellSpan,
  now: ReadonlyMap<number, number>,
): void {
  const { hyperlinkTargets, hyperlinkAreas, editJournal } = state
  const targets = hyperlinkTargets.get(sheetId)
  const areas = hyperlinkAreas.get(sheetId)
  const ranged = (row: number, column: number): boolean => {
    if (areas === undefined) return false
    if (areas.has(`${row}:${column}`)) return true
    for (const link of areas.values()) {
      if (
        row >= link.startRow &&
        row <= link.endRow &&
        column >= link.startColumn &&
        column <= link.endColumn
      ) {
        return true
      }
    }
    return false
  }
  for (let column = area.startColumn; column <= area.endColumn; column += 1) {
    // What each row of the area holds now: the link of the cell that came to it.
    const after = new Map<number, string | null>()
    for (let row = area.startRow; row <= area.endRow; row += 1) {
      if (ranged(row, column)) continue
      const key = `${row}:${column}`
      const edited = editJournal.hyperlinks.get(sheetId)?.get(key)
      const target = edited === undefined ? targets?.get(key) : edited
      after.set(now.get(row) ?? row, target ?? null)
    }
    for (let row = area.startRow; row <= area.endRow; row += 1) {
      if (ranged(row, column) || !after.has(row)) continue
      const key = `${row}:${column}`
      const want = after.get(row) ?? null
      if (want === (fileHyperlinkAt(state, sheetId, row, column) ?? null)) {
        editJournal.hyperlinks.get(sheetId)?.delete(key)
      } else recordHyperlinkEdit(editJournal, sheetId, row, column, want)
    }
  }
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
