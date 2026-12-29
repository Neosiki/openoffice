/**
 * Excel-semantics Ctrl/Cmd+Arrow (and +Shift) data-edge navigation.
 *
 * Univer's jump navigation decides "does this cell have content" from the
 * computed display value only (`cellHasValue`: v non-empty or rich text p).
 * Excel stops at any cell with a value OR A FORMULA — so upstream skips
 * formula cells whose result is an empty string, and, worse, in cache mode
 * (values not materialized client-side) whole formula regions look blank and
 * Ctrl+Down sails past them to the sheet end.
 *
 * Fix: re-register the eight jump shortcuts (move + expand × 4 directions)
 * at a higher priority with the same preconditions, backed by a faithful
 * port of Univer's findNextGapRange whose emptiness test also counts
 * formulas (f / shared-formula si) and any present value including "".
 * Plain arrow keys and every other selection command stay upstream; when
 * the precondition fails (cell editor open, formula bar focused) the
 * dispatcher falls through to Univer's own items untouched.
 *
 * Where the grid does not hold the whole file, the walk goes on in the file
 * past the loaded cells, and Ctrl+A takes the file's data (file-edges.ts).
 */
import {
  CommandType,
  Direction,
  ICommandService,
  IUniverInstanceService,
  RANGE_TYPE,
  Rectangle,
  getReverseDirection,
} from '@univerjs/core'
import type { ICellData, ICommand, IRange, Worksheet } from '@univerjs/core'
import { IShortcutService, KeyCode, MetaKeys } from '@univerjs/ui'
import type { IShortcutItem } from '@univerjs/ui'
import {
  ScrollToCellOperation,
  SelectionMoveType,
  SetSelectionsOperation,
  SheetsSelectionsService,
  alignToMergedCellsBorders,
  getCellAtRowCol,
  getSheetCommandTarget,
} from '@univerjs/sheets'
import type { ISelectionWithStyle } from '@univerjs/sheets'
import { whenSheetEditorFocused } from '@univerjs/sheets-ui'
import { fileDataRange, fileEdge, leavesLoadedCells } from './file-edges'
import { excelCellHasValue } from './filled-cell'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

const MOVE_JUMP_COMMAND_ID = 'genoffice.command.move-selection-excel-jump'
const EXPAND_JUMP_COMMAND_ID = 'genoffice.command.expand-selection-excel-jump'

interface IJumpParams {
  direction: Direction
}

type MatrixCell = ICellData & { rowSpan?: number; colSpan?: number }

function rangeHasValue(
  worksheet: Worksheet,
  row: number,
  col: number,
  rowEnd: number,
  colEnd: number,
): { hasValue: boolean; matrix: ReturnType<Worksheet['getMatrixWithMergedCells']> } {
  let hasValue = false
  const matrix = worksheet
    .getMatrixWithMergedCells(row, col, rowEnd, colEnd)
    .forValue((_, __, value) => {
      if (excelCellHasValue(value as MatrixCell)) {
        hasValue = true
        return false
      }
    })
  return { hasValue, matrix }
}

function getEdgeOfRange(startRange: IRange, direction: Direction, worksheet: Worksheet): IRange {
  let destRange: IRange
  switch (direction) {
    case Direction.UP:
      destRange = {
        startRow: startRange.startRow,
        startColumn: startRange.startColumn,
        endRow: startRange.startRow,
        endColumn: startRange.endColumn,
        rangeType: RANGE_TYPE.NORMAL,
      }
      break
    case Direction.DOWN:
      destRange = {
        startRow: startRange.endRow,
        startColumn: startRange.startColumn,
        endRow: startRange.endRow,
        endColumn: startRange.endColumn,
        rangeType: RANGE_TYPE.NORMAL,
      }
      break
    case Direction.LEFT:
      destRange = {
        startRow: startRange.startRow,
        startColumn: startRange.startColumn,
        endRow: startRange.endRow,
        endColumn: startRange.startColumn,
        rangeType: RANGE_TYPE.NORMAL,
      }
      break
    case Direction.RIGHT:
      destRange = {
        startRow: startRange.startRow,
        startColumn: startRange.endColumn,
        endRow: startRange.endRow,
        endColumn: startRange.endColumn,
        rangeType: RANGE_TYPE.NORMAL,
      }
      break
    default:
      throw new Error('Invalid direction')
  }
  return alignToMergedCellsBorders(destRange, worksheet, false)
}

/**
 * Faithful port of Univer's findNextGapRange with the Excel emptiness test.
 * Walks whole rows/columns of the (merge-aligned) edge range towards
 * `direction`, stopping at data-block boundaries the way Ctrl+Arrow does.
 */
function findNextGapRange(startRange: IRange, direction: Direction, worksheet: Worksheet): IRange {
  const destRange = { ...startRange }
  const { startRow, startColumn, endRow, endColumn } = getEdgeOfRange(
    startRange,
    direction,
    worksheet,
  )
  let currentPositionHasValue = rangeHasValue(
    worksheet,
    startRow,
    startColumn,
    endRow,
    endColumn,
  ).hasValue
  let firstMove = true
  let shouldContinue = true
  while (shouldContinue) {
    if (Direction.UP === direction) {
      let next = destRange.startRow - 1
      while (next > -1 && !worksheet.getRowVisible(next)) next -= 1
      if (next === -1) break
      const { hasValue: nextRangeHasValue, matrix } = rangeHasValue(
        worksheet,
        next,
        destRange.startColumn,
        next,
        destRange.endColumn,
      )
      if (currentPositionHasValue && !nextRangeHasValue && !firstMove) break
      if (matrix.getLength() !== 0) {
        let min = next
        matrix.forValue((row) => {
          min = Math.min(row, min)
        })
        destRange.startRow = min
      } else {
        destRange.startRow = next
      }
      destRange.endRow = destRange.startRow
      if (!currentPositionHasValue && nextRangeHasValue) break
      currentPositionHasValue = nextRangeHasValue
      firstMove = false
    } else if (Direction.DOWN === direction) {
      let next = destRange.endRow + 1
      while (next < worksheet.getRowCount() && !worksheet.getRowVisible(next)) next += 1
      if (next === worksheet.getRowCount()) break
      const { hasValue: nextRangeHasValue, matrix } = rangeHasValue(
        worksheet,
        next,
        destRange.startColumn,
        next,
        destRange.endColumn,
      )
      if (currentPositionHasValue && !nextRangeHasValue && !firstMove) break
      if (matrix.getLength() !== 0) {
        let max = next
        matrix.forValue((row, _, value) => {
          max = Math.max(row + ((value as MatrixCell).rowSpan || 1) - 1, max)
        })
        destRange.endRow = max
      } else {
        destRange.endRow = next
      }
      destRange.startRow = destRange.endRow
      if (!currentPositionHasValue && nextRangeHasValue) break
      currentPositionHasValue = nextRangeHasValue
      firstMove = false
    } else if (Direction.LEFT === direction) {
      let next = destRange.startColumn - 1
      while (next > -1 && !worksheet.getColVisible(next)) next -= 1
      if (next === -1) break
      const { hasValue: nextRangeHasValue, matrix } = rangeHasValue(
        worksheet,
        destRange.startRow,
        next,
        destRange.endRow,
        next,
      )
      if (currentPositionHasValue && !nextRangeHasValue && !firstMove) break
      if (matrix.getLength() !== 0) {
        let min = next
        matrix.forValue((_, col) => {
          min = Math.min(col, min)
        })
        destRange.startColumn = min
      } else {
        destRange.startColumn = next
      }
      destRange.endColumn = destRange.startColumn
      if (!currentPositionHasValue && nextRangeHasValue) break
      currentPositionHasValue = nextRangeHasValue
      firstMove = false
    } else if (Direction.RIGHT === direction) {
      let next = destRange.endColumn + 1
      while (next < worksheet.getColumnCount() && !worksheet.getColVisible(next)) next += 1
      if (next === worksheet.getColumnCount()) break
      const { hasValue: nextRangeHasValue, matrix } = rangeHasValue(
        worksheet,
        destRange.startRow,
        next,
        destRange.endRow,
        next,
      )
      if (currentPositionHasValue && !nextRangeHasValue && !firstMove) break
      if (matrix.getLength() !== 0) {
        let max = next
        matrix.forValue((_, col, value) => {
          max = Math.max(col + ((value as MatrixCell).colSpan || 1) - 1, max)
        })
        destRange.endColumn = max
      } else {
        destRange.endColumn = next
      }
      destRange.startColumn = destRange.endColumn
      if (!currentPositionHasValue && nextRangeHasValue) break
      currentPositionHasValue = nextRangeHasValue
      firstMove = false
    } else {
      shouldContinue = false
    }
  }
  return destRange
}

/** anchor the walk on the selection's primary (active) cell, as upstream does */
function getStartRange(
  range: IRange,
  primary: { actualRow: number; actualColumn: number } | null | undefined,
  direction: Direction,
): IRange {
  const ret = Rectangle.clone(range)
  if (primary == null) return ret
  switch (direction) {
    case Direction.UP:
    case Direction.DOWN:
      ret.startColumn = ret.endColumn = primary.actualColumn
      break
    case Direction.LEFT:
    case Direction.RIGHT:
      ret.startRow = ret.endRow = primary.actualRow
      break
  }
  return ret
}

function expandToNextGapRange(
  startRange: IRange,
  direction: Direction,
  worksheet: Worksheet,
): IRange {
  const next = findNextGapRange(startRange, direction, worksheet)
  return alignToMergedCellsBorders(Rectangle.union(next, startRange), worksheet, true)
}

function shrinkToNextGapRange(
  startRange: IRange,
  anchorRange: IRange,
  direction: Direction,
  worksheet: Worksheet,
): IRange {
  const nextGap = findNextGapRange(
    getEdgeOfRange(startRange, getReverseDirection(direction), worksheet),
    direction,
    worksheet,
  )
  if (direction === Direction.UP && nextGap.startRow <= startRange.startRow) {
    return alignToMergedCellsBorders(
      { ...anchorRange, startColumn: startRange.startColumn, endColumn: startRange.endColumn },
      worksheet,
      true,
    )
  }
  if (direction === Direction.DOWN && nextGap.endRow >= startRange.endRow) {
    return alignToMergedCellsBorders(
      { ...anchorRange, startColumn: startRange.startColumn, endColumn: startRange.endColumn },
      worksheet,
      true,
    )
  }
  if (direction === Direction.LEFT && nextGap.startColumn <= startRange.startColumn) {
    return alignToMergedCellsBorders(
      { ...anchorRange, startRow: startRange.startRow, endRow: startRange.endRow },
      worksheet,
      true,
    )
  }
  if (direction === Direction.RIGHT && nextGap.endColumn >= startRange.endColumn) {
    return alignToMergedCellsBorders(
      { ...anchorRange, startRow: startRange.startRow, endRow: startRange.endRow },
      worksheet,
      true,
    )
  }
  return Rectangle.union(Rectangle.clone(anchorRange), nextGap)
}

function checkIfShrink(
  selection: ISelectionWithStyle,
  direction: Direction,
  worksheet: Worksheet,
): boolean {
  const { primary, range } = selection
  const startRange = Rectangle.clone(range)
  switch (direction) {
    case Direction.UP:
    case Direction.DOWN:
      startRange.startRow = primary?.startRow ?? range.startRow
      startRange.endRow = primary?.endRow ?? range.startRow
      break
    case Direction.LEFT:
    case Direction.RIGHT:
      startRange.startColumn = primary?.startColumn ?? range.startColumn
      startRange.endColumn = primary?.endColumn ?? range.startColumn
      break
  }
  const anchorRange = getEdgeOfRange(startRange, direction, worksheet)
  switch (direction) {
    case Direction.DOWN:
      return range.startRow < anchorRange.startRow
    case Direction.UP:
      return range.endRow > anchorRange.endRow
    case Direction.LEFT:
      return anchorRange.endColumn < range.endColumn
    case Direction.RIGHT:
      return anchorRange.startColumn > range.startColumn
    default:
      return false
  }
}

/**
 * The cell to reveal after Ctrl+Shift+Arrow: the range corner AWAY from the
 * anchor on the moving axis (covers expand and shrink in one rule — after a
 * shrink the moving edge sits opposite the direction key), the anchor's own
 * row/column on the other axis so the viewport never scrolls sideways for a
 * vertical extension (and vice versa).
 */
function getExpandFocusCell(
  destRange: IRange,
  primary: { startRow: number; startColumn: number } | null | undefined,
  direction: Direction,
): { row: number; column: number } {
  const vertical = direction === Direction.UP || direction === Direction.DOWN
  const anchorRow = primary?.startRow ?? destRange.startRow
  const anchorColumn = primary?.startColumn ?? destRange.startColumn
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
  return {
    row: vertical
      ? anchorRow === destRange.startRow
        ? destRange.endRow
        : destRange.startRow
      : clamp(anchorRow, destRange.startRow, destRange.endRow),
    column: vertical
      ? clamp(anchorColumn, destRange.startColumn, destRange.endColumn)
      : anchorColumn === destRange.startColumn
        ? destRange.endColumn
        : destRange.startColumn,
  }
}

const SELECT_ALL_COMMAND = 'sheet.command.select-all'

export function registerExcelJumpNav(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
): void {
  const injector = runtime.univer.__getInjector()
  const commandService = injector.get(ICommandService)
  const shortcutService = injector.get(IShortcutService)

  /** The jump looked up in the file: true when the grid could not tell where it ends. */
  const jumpInFile = (
    worksheet: Worksheet,
    from: { row: number; column: number },
    to: { row: number; column: number },
    direction: Direction,
    arrive: (cell: { row: number; column: number }) => void,
  ): boolean => {
    const state = lazyWorkbookRef.current
    const sheetId = worksheet.getSheetId()
    if (!state || !leavesLoadedCells(state, sheetId, from, to, direction)) return false
    const vertical = direction === Direction.UP || direction === Direction.DOWN
    const gridEnd = (vertical ? worksheet.getRowCount() : worksheet.getColumnCount()) - 1
    const before = injector.get(SheetsSelectionsService).getCurrentLastSelection()
    const isCurrent = (): boolean =>
      lazyWorkbookRef.current === state &&
      injector.get(SheetsSelectionsService).getCurrentLastSelection() === before
    void fileEdge(state, sheetId, from, direction, gridEnd, isCurrent).then((line) => {
      if (line !== null && isCurrent())
        arrive(vertical ? { ...from, row: line } : { ...from, column: line })
    })
    return true
  }

  runtime.univerAPI.addEvent(runtime.univerAPI.Event.BeforeCommandExecute, (event) => {
    if (event.id !== SELECT_ALL_COMMAND) return
    const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
    const selection = injector.get(SheetsSelectionsService).getCurrentLastSelection()
    if (!target || !selection) return
    const { unitId, subUnitId } = target
    const range = fileDataRange(lazyWorkbookRef.current, subUnitId)
    if (!range || !Rectangle.contains(range, selection.range)) return
    if (Rectangle.equals(range, selection.range)) return
    event.cancel = true
    commandService.syncExecuteCommand(SetSelectionsOperation.id, {
      unitId,
      subUnitId,
      selections: [{ range, primary: selection.primary }],
    })
  })

  const moveCommand: ICommand<IJumpParams> = {
    id: MOVE_JUMP_COMMAND_ID,
    type: CommandType.COMMAND,
    handler: (accessor, params) => {
      if (!params) return false
      const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
      if (!target) return false
      const { workbook, worksheet } = target
      const selection = accessor.get(SheetsSelectionsService).getCurrentLastSelection()
      if (!selection) return false
      const { direction } = params
      const { range, primary } = selection
      const startRange = getStartRange(range, primary, direction)
      const next = findNextGapRange(startRange, direction, worksheet)
      const select = ({ row, column }: { row: number; column: number }): Promise<boolean> => {
        const destRange = getCellAtRowCol(row, column, worksheet)
        return commandService.executeCommand(SetSelectionsOperation.id, {
          unitId: workbook.getUnitId(),
          subUnitId: worksheet.getSheetId(),
          selections: [
            {
              range: Rectangle.clone(destRange),
              primary: {
                startRow: destRange.startRow,
                startColumn: destRange.startColumn,
                endRow: destRange.endRow,
                endColumn: destRange.endColumn,
                actualRow: row,
                actualColumn: column,
                isMerged: destRange.isMerged,
                isMergedMainCell: destRange.startRow === row && destRange.startColumn === column,
              },
            },
          ],
          type: SelectionMoveType.MOVE_END,
          reveal: true,
        })
      }
      const from = { row: startRange.startRow, column: startRange.startColumn }
      const to = { row: next.startRow, column: next.startColumn }
      if (jumpInFile(worksheet, from, to, direction, (cell) => void select(cell))) return true
      const destRange = getCellAtRowCol(next.startRow, next.startColumn, worksheet)
      return Rectangle.equals(destRange, startRange) ? false : select(to)
    },
  }

  const expandCommand: ICommand<IJumpParams> = {
    id: EXPAND_JUMP_COMMAND_ID,
    type: CommandType.COMMAND,
    handler: (accessor, params) => {
      if (!params) return false
      const target = getSheetCommandTarget(accessor.get(IUniverInstanceService))
      if (!target) return false
      const { worksheet, unitId, subUnitId } = target
      const selection = accessor.get(SheetsSelectionsService).getCurrentLastSelection()
      if (!selection) return false
      const { direction } = params
      const { range: startRange, primary } = selection
      const destRange = !checkIfShrink(selection, direction, worksheet)
        ? expandToNextGapRange(startRange, direction, worksheet)
        : shrinkToNextGapRange(
            startRange,
            { ...Rectangle.clone(primary as IRange), rangeType: RANGE_TYPE.NORMAL },
            direction,
            worksheet,
          )
      if (selection.range.rangeType !== undefined) destRange.rangeType = selection.range.rangeType
      const moving = (range: IRange): number => {
        if (direction === Direction.DOWN) return range.endRow
        if (direction === Direction.UP) return range.startRow
        return direction === Direction.RIGHT ? range.endColumn : range.startColumn
      }
      const vertical = direction === Direction.UP || direction === Direction.DOWN
      const cellAt = (range: IRange): { row: number; column: number } =>
        vertical
          ? { row: moving(range), column: primary?.startColumn ?? range.startColumn }
          : { row: primary?.startRow ?? range.startRow, column: moving(range) }
      const extendTo = ({ row, column }: { row: number; column: number }): void => {
        const range = { ...startRange }
        if (direction === Direction.DOWN) range.endRow = row
        else if (direction === Direction.UP) range.startRow = row
        else if (direction === Direction.RIGHT) range.endColumn = column
        else range.startColumn = column
        extend(range)
      }
      // `reveal` scrolls to `primary` — the anchor, which never moves while
      // extending — so upstream pairs its ExpandSelectionCommand with a scroll
      // controller listener that follows the moving edge. That listener keys
      // on upstream's command id and never fires for this override, leaving
      // the viewport behind the growing selection (user report:
      // Ctrl+Shift+Down extended B2:B65 with no scroll). Reveal the moving
      // edge ourselves; the scroll no-ops when it is already visible.
      const extend = (range: IRange): boolean => {
        const applied = commandService.syncExecuteCommand(SetSelectionsOperation.id, {
          unitId,
          subUnitId,
          type: SelectionMoveType.MOVE_END,
          selections: [{ range, primary }],
          reveal: true,
        })
        if (applied) {
          const { row, column } = getExpandFocusCell(range, primary, direction)
          commandService.syncExecuteCommand(ScrollToCellOperation.id, {
            unitId,
            subUnitId,
            range: {
              startRow: row,
              endRow: row,
              startColumn: column,
              endColumn: column,
              rangeType: RANGE_TYPE.NORMAL,
            },
          })
        }
        return applied
      }
      const grows = !checkIfShrink(selection, direction, worksheet)
      if (
        grows &&
        jumpInFile(worksheet, cellAt(startRange), cellAt(destRange), direction, extendTo)
      ) {
        return true
      }
      return Rectangle.equals(destRange, startRange) ? false : extend(destRange)
    },
  }

  // registrations live for the app lifetime (one workbook per window)
  commandService.registerCommand(moveCommand)
  commandService.registerCommand(expandCommand)

  const directions: Array<[Direction, KeyCode]> = [
    [Direction.DOWN, KeyCode.ARROW_DOWN],
    [Direction.UP, KeyCode.ARROW_UP],
    [Direction.LEFT, KeyCode.ARROW_LEFT],
    [Direction.RIGHT, KeyCode.ARROW_RIGHT],
  ]
  for (const [direction, keyCode] of directions) {
    const move: IShortcutItem<IJumpParams> = {
      id: MOVE_JUMP_COMMAND_ID,
      // outranks Univer's own items on the same binding; when the
      // precondition fails the dispatcher falls through to upstream
      priority: 100,
      binding: keyCode | MetaKeys.CTRL_COMMAND,
      preconditions: whenSheetEditorFocused,
      staticParameters: { direction },
    }
    const expand: IShortcutItem<IJumpParams> = {
      id: EXPAND_JUMP_COMMAND_ID,
      priority: 100,
      binding: keyCode | MetaKeys.CTRL_COMMAND | MetaKeys.SHIFT,
      preconditions: whenSheetEditorFocused,
      staticParameters: { direction },
    }
    shortcutService.registerShortcut(move)
    shortcutService.registerShortcut(expand)
  }
}

/** exported for tests */
export const _internals = {
  excelCellHasValue,
  findNextGapRange,
  getExpandFocusCell,
  MOVE_JUMP_COMMAND_ID,
  EXPAND_JUMP_COMMAND_ID,
}
