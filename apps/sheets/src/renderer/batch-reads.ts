/**
 * Keeps the order of one AI batch for the operations that read cells.
 *
 * sort_range and find_replace are worked out into single-cell writes while the batch is planned,
 * from the cells as they are before any of it runs. A cell the same batch wrote earlier was then
 * sorted, or searched, with its old content, and that content was written over the new one: "fix
 * this score and sort" kept the old score. Here such an operation is worked out from what the
 * batch has written so far. Where that cannot be known while planning, the batch is refused.
 */
import {
  formatAddress,
  parseAddress,
  parseRange,
  rangeCellCount,
  type RangeBounds,
} from '@genoffice/xlsx-gateway/domain/cell-address'
import {
  copyTargetBounds,
  expandToPrimitiveOps,
  MAX_EXPANDED_CELL_OPS,
  type WorkbookOperation,
} from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import type { CellState } from '@genoffice/xlsx-gateway/domain/workbook.types'

type CellReader = (address: string, sheetId: string) => CellState

const overlaps = (a: RangeBounds, b: RangeBounds): boolean =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

const readsCells = (op: WorkbookOperation) => op.op === 'sort_range' || op.op === 'find_replace'

const apart = (op: string, range: string, why: string): Error =>
  new Error(
    `${op} on ${range} cannot share a batch with an earlier operation that ${why} — nothing was applied. ` +
      `Propose the earlier operations first, then the ${op} in a separate batch.`,
  )

/** The same batch, with every sort and replace that follows writes to its range worked out. */
export function settleBatchReads(
  operations: readonly WorkbookOperation[],
  readCell: CellReader,
): readonly WorkbookOperation[] {
  if (!operations.some((op, index) => index > 0 && readsCells(op))) return operations
  // cells written so far, and ranges whose new content only the apply step knows
  const written = new Map<string, Map<string, CellState>>()
  const bulk: Array<{ sheetId: string; bounds: RangeBounds }> = []
  const note = (sheetId: string, address: string, cell: CellState): void => {
    const { row, column } = parseAddress(address)
    let cells = written.get(sheetId)
    if (!cells) written.set(sheetId, (cells = new Map()))
    cells.set(formatAddress(row, column), cell)
  }
  const read: CellReader = (address, sheetId) =>
    written.get(sheetId)?.get(address) ?? readCell(address, sheetId)
  const noteAll = (expanded: ReturnType<typeof expandToPrimitiveOps>): void => {
    for (const op of expanded) {
      if (op.op === 'set_cell') note(op.sheetId, op.address, { value: op.value })
      else if (op.op === 'set_formula')
        note(op.sheetId, op.address, { value: null, formula: op.formula })
      else if (op.op === 'clear_cell') note(op.sheetId, op.address, { value: null })
      else if (op.op === 'clear_range')
        bulk.push({ sheetId: op.sheetId, bounds: parseRange(op.range) })
    }
  }

  const settled: WorkbookOperation[] = []
  for (const op of operations) {
    if (op.op === 'sort_range' || op.op === 'find_replace') {
      const bounds = parseRange(op.range)
      const cells = [...(written.get(op.sheetId)?.keys() ?? [])]
      const touchesWritten = cells.some((address) => {
        const { row, column } = parseAddress(address)
        return overlaps(bounds, {
          startRow: row,
          endRow: row,
          startColumn: column,
          endColumn: column,
        })
      })
      if (rangeCellCount(bounds) > MAX_EXPANDED_CELL_OPS) {
        // left whole for the apply step, which runs it before any single-cell write
        if (touchesWritten) throw apart(op.op, op.range, 'writes cells in that range')
        bulk.push({ sheetId: op.sheetId, bounds })
        settled.push(op)
        continue
      }
      if (bulk.some((area) => area.sheetId === op.sheetId && overlaps(area.bounds, bounds))) {
        throw apart(op.op, op.range, 'fills, copies, clears or rearranges that range')
      }
      const expanded = expandToPrimitiveOps([op], read)
      noteAll(expanded)
      if (!touchesWritten) {
        settled.push(op)
        continue
      }
      for (const change of expanded) {
        // the guard of a sort's write is the content before the batch, which was written over since
        if (change.op === 'set_cell')
          settled.push({
            op: 'set_cell',
            sheetId: change.sheetId,
            address: change.address,
            value: change.value,
          })
      }
      continue
    }
    settled.push(op)
    if (
      op.op === 'set_cell' ||
      op.op === 'set_formula' ||
      op.op === 'clear_cell' ||
      op.op === 'set_range' ||
      op.op === 'clear_range'
    ) {
      noteAll(expandToPrimitiveOps([op]))
    } else if (op.op === 'fill_range') {
      bulk.push({ sheetId: op.sheetId, bounds: parseRange(op.target) })
    } else if (op.op === 'copy_range' || op.op === 'move_range') {
      bulk.push({ sheetId: op.sheetId, bounds: copyTargetBounds(op) })
      if (op.op === 'move_range') {
        bulk.push({ sheetId: op.sourceSheetId ?? op.sheetId, bounds: parseRange(op.source) })
      }
    }
  }
  return settled
}
