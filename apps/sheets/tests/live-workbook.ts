// A real headless Univer holding a workbook that is all in the grid, with the
// app's live formulas, wide edits, wide moves and undo journal installed, and
// edits journaled as App.tsx journals them.
import {
  CommandType,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  RedoCommand,
  UndoCommand,
  Univer,
  UniverInstanceType,
  type ICellData,
  type IRange,
  type IStyleData,
  type Workbook,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/sheets-conditional-formatting'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import { UniverSheetsSortPlugin } from '@univerjs/sheets-sort'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import { expect, vi } from 'vitest'

import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'
import {
  ROW_COLUMN_MUTATIONS,
  SET_NUMFMT_MUTATION,
  SET_RANGE_VALUES_MUTATION,
} from '../src/renderer/app-constants'
import { calculated } from '../src/renderer/await-recalc'
import {
  createEditJournal,
  journalSize,
  nothingReplaced,
  recordSetRangeValues,
  recordStructuralOp,
  toSaveBulkConstantFills,
  toSaveEdits,
  toSaveRangeStyles,
  toSaveStructuralOps,
  withNewContent,
} from '../src/renderer/edit-journal'
import type { CellRows } from '../src/renderer/formula-areas'
import { installFormulaKeepOnFormat } from '../src/renderer/formula-keep-on-format'
import type { FormulaRun } from '../src/renderer/formula-runs'
import { formulaEngineIdle } from '../src/renderer/formula-stream-hold'
import { installLiveFormulas, LiveFormulas } from '../src/renderer/live-formulas'
import { installNumberString } from '../src/renderer/number-string'
import { installRangeMath } from '../src/renderer/range-math'
import { cellsInGrid } from '../src/renderer/shared-formula-journal'
import { installTextKeepsKind } from '../src/renderer/text-keeps-kind'
import {
  beginUndoStep,
  installUndoJournal,
  isRestoredContent,
  noteRestoredLines,
  restoring,
} from '../src/renderer/undo-journal'
import {
  installJournalSuppressionUndoFilter,
  journalSuppression,
  type LazyWorkbookState,
  type UniverRuntime,
  type HyperlinkArea,
} from '../src/renderer/univer-state'
import { installWideEdits, type WideEdits } from '../src/renderer/wide-edits'
import { installWideMoves } from '../src/renderer/wide-moves'

export const UNIT = 'file-wide'
export const ROWS = 25_000

export interface SheetSpec {
  readonly id: string
  readonly name: string
  readonly rows?: number
  readonly columns?: number
  readonly cell?: (row: number, column: number) => ICellData | undefined
  /** Formulas as the file has them: texts aside, results left to the app. */
  readonly formulas?: readonly FormulaRun[]
  readonly merges?: readonly IRange[]
}

export interface BookOptions {
  readonly sheets?: readonly SheetSpec[]
  readonly styles?: Record<string, IStyleData>
  /** What the file is told by; another one is the file after a save. */
  readonly sha256?: string
  /** A small workbook: its cells have the formulas, and Univer's engine calculates. */
  readonly formulaMode?: boolean
}

/** A: 1..n, B: texts that repeat, C: =A*2 filled down, D and E empty. */
export const usualSheet = (rows = ROWS): SheetSpec => ({
  id: 's1',
  name: 'Data',
  rows,
  columns: 8,
  cell: (row, column) => {
    if (column === 0) return { v: row + 1, t: 2 }
    if (column === 1) return { v: `item ${row % 10}`, t: 1 }
    return undefined
  },
  formulas: [{ column: 2, row: 0, count: rows, text: '=A1*2' }],
})

export async function openBook(options: BookOptions = {}) {
  const { sheets = [usualSheet()], styles = {}, sha256 = 'wide', formulaMode = false } = options
  const unitId = `file-${sha256}`
  installJournalSuppressionUndoFilter()
  installRangeMath()
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  // Facades of UI packages that sources import ask for the render manager.
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.registerPlugin(UniverSheetsNumfmtPlugin)
  univer.registerPlugin(UniverSheetsFilterPlugin)
  univer.registerPlugin(UniverSheetsSortPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  univer.registerPlugin(UniverDataValidationPlugin)
  univer.registerPlugin(UniverSheetsDataValidationPlugin)
  univer.registerPlugin(UniverSheetsTablePlugin)

  const data = sheets.map((spec) => {
    const { id, name, rows = 100, columns = 8, cell, merges = [], formulas = [] } = spec
    const cellData: Record<number, Record<number, ICellData>> = {}
    for (let row = 0; cell && row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const given = cell(row, column)
        if (given) (cellData[row] ??= {})[column] = given
      }
    }
    for (const { column, row, count, text } of formulaMode ? formulas : []) {
      for (let at = 0; at < count; at += 1) {
        const cells = (cellData[row + at] ??= {})
        cells[column] = { ...cells[column], f: offsetFormulaRefs(text, at, 0) }
      }
    }
    return { id, name, rowCount: rows, columnCount: columns, cellData, mergeData: [...merges] }
  })
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: unitId,
    name: 'wide',
    styles: structuredClone(styles),
    sheetOrder: data.map(({ id }) => id),
    sheets: Object.fromEntries(data.map((sheet) => [sheet.id, sheet])),
  } as never)

  const injector = univer.__getInjector()
  const commands = injector.get(ICommandService)
  const api = FUniver.newAPI(univer)
  const runtime = { univer, univerAPI: api } as unknown as UniverRuntime
  injector.get(IUndoRedoService)
  const instances = injector.get(IUniverInstanceService)
  instances.focusUnit(unitId)
  const workbook = instances.getUnit<Workbook>(unitId)!

  const state = {
    file: {
      sha256,
      date1904: false,
      definedNames: [],
      sheets: data.map(({ id, name, rowCount, columnCount }) => ({
        ...{ id, name, rowCount, columnCount },
        ...{ tables: [], pivotRanges: [] },
      })),
    },
    editJournal: Object.assign(createEditJournal(), { replaced: nothingReplaced() }),
    formulaMode,
    flags: { preloadComplete: true, preloadRunning: false },
    hyperlinkTargets: new Map<string, Map<string, string>>(),
    hyperlinkAreas: new Map<string, Map<string, HyperlinkArea>>(),
    formulaText: new Map(),
    sharedFormulaGroups: new Map(),
    sheetProtections: new Map(data.map(({ id }) => [id, { protected: false }])),
    sheetProtectedRanges: new Map(),
    loadedRanges: new Map(
      data.map(({ id, rowCount, columnCount }) => [
        id,
        { startRow: 0, endRow: rowCount - 1, startColumn: 0, endColumn: columnCount - 1 },
      ]),
    ),
    decorationsPendingSheets: new Set(),
    showFormulaSheets: new Set(),
  } as unknown as LazyWorkbookState
  const lazyWorkbookRef = { current: state }
  const { editJournal } = state

  const numberString = installNumberString(runtime)
  let edits: WideEdits | null = null
  const onKept = vi.fn()
  const live = new LiveFormulas(runtime, state, {
    onResults: (sheetId, range) => edits?.contentChanged(sheetId, range),
    onKept,
    onProgress: () => undefined,
  })
  if (!formulaMode) state.live = live
  installLiveFormulas(runtime)
  installFormulaKeepOnFormat(runtime)
  installTextKeepsKind(runtime)
  installUndoJournal({ runtime, lazyWorkbookRef, onRestored: () => undefined })
  const arrayFormula = vi.fn()
  const moved = vi.fn()
  edits = installWideEdits({
    runtime,
    lazyWorkbookRef,
    onEdited: () => undefined,
    onContent: () => undefined,
    onArrayFormula: arrayFormula,
    onMoved: moved,
  })
  const moves = installWideMoves({
    runtime,
    lazyWorkbookRef,
    edits,
    onArrayFormula: arrayFormula,
  })

  commands.beforeCommandExecuted(({ type }) => {
    if (type !== CommandType.COMMAND || journalSuppression.active) return
    beginUndoStep(state)
    state.live?.commandBegins()
  })
  commands.onCommandExecuted((event, options) => {
    const given = options as { fromFormula?: boolean } | undefined
    if (journalSuppression.active || given?.fromFormula) return
    const params = event.params as {
      subUnitId: string
      cellValue?: CellRows
      range?: IRange
    }
    if (event.id === SET_RANGE_VALUES_MUTATION || event.id === SET_NUMFMT_MUTATION) {
      if (isRestoredContent(params.subUnitId, params.cellValue)) return
      const recorded = recordSetRangeValues(
        editJournal,
        params.subUnitId,
        params.cellValue as never,
        undefined,
        cellsInGrid(runtime, params.subUnitId),
      )
      const written = withNewContent(recorded, params.cellValue)
      if (written.length > 0) {
        state.live?.contentWritten(params.subUnitId, written, params.cellValue)
      }
      return
    }
    const lines = ROW_COLUMN_MUTATIONS[event.id]
    if (!lines || !params.range) return
    const { startRow, endRow, startColumn, endColumn } = params.range
    const [index, last] = lines.axis === 'row' ? [startRow, endRow] : [startColumn, endColumn]
    const op = { kind: lines.kind, index, count: last - index + 1 }
    const { active } = restoring
    const undone = recordStructuralOp(editJournal, params.subUnitId, op, undefined, active)
    if (undone) noteRestoredLines(params.subUnitId, op)
    state.live?.linesChanged(params.subUnitId, op)
  })

  for (const { id, formulas = [] } of formulaMode ? [] : sheets) {
    for (const run of formulas) live.runsOf(id).put(run.column, [run])
  }
  if (!formulaMode) live.start([])

  const sheetOf = (sheetId = sheets[0]!.id) => workbook.getSheetBySheetId(sheetId)!
  const raw = (row: number, column: number, sheetId?: string): ICellData | undefined =>
    sheetOf(sheetId).getCellMatrix().getValue(row, column) ?? undefined
  const styleOf = (row: number, column: number, sheetId?: string): IStyleData | undefined => {
    const s = raw(row, column, sheetId)?.s
    return (typeof s === 'string' ? workbook.getStyles().get(s) : s) ?? undefined
  }
  const settled = async (): Promise<void> => {
    if (state.live) {
      if (!(await calculated(runtime, live, 30_000))) throw new Error('still calculating')
      return
    }
    // Univer's engine begins a moment after the write.
    await new Promise((resolve) => setTimeout(resolve, 0))
    await vi.waitFor(() => expect(formulaEngineIdle(runtime)).toBe(true), 30_000)
  }

  /** Every cell that has something, as a user sees it: value, formula, format. */
  const picture = (sheetId = sheets[0]!.id): string[] => {
    const lines: string[] = []
    sheetOf(sheetId)
      .getCellMatrix()
      .forValue((row, column, cell) => {
        const value = cell?.v ?? cell?.p?.body?.dataStream ?? null
        const formula = cell?.f ?? live.textAt(sheetId, row, column) ?? null
        const style = styleOf(row, column, sheetId)
        const look = style && Object.values(style).some((one) => one !== null) ? style : null
        if (value === null && formula === null && !look) return
        lines.push(JSON.stringify([row, column, value, formula, look]))
      })
    return lines.sort()
  }

  await settled()

  return {
    ...{ univer, runtime, state, live, edits, workbook, commands, lazyWorkbookRef },
    ...{ raw, styleOf, settled, picture, onKept, arrayFormula, moved },
    sheet: sheetOf,
    value: (row: number, column: number, sheetId?: string) => raw(row, column, sheetId)?.v,
    formula: (row: number, column: number, sheetId = sheets[0]!.id) =>
      live.textAt(sheetId, row, column),
    at: (sheetId = sheets[0]!.id) => ({ unitId, subUnitId: sheetId }),
    run: <P extends object>(id: string, params: P): Promise<boolean> =>
      commands.executeCommand<P, boolean>(id, params),
    /** Types into one cell, as the cell editor writes it. */
    async type(row: number, column: number, cell: ICellData, sheetId = sheets[0]!.id) {
      await commands.executeCommand('sheet.command.set-range-values', {
        unitId,
        subUnitId: sheetId,
        range: { startRow: row, endRow: row, startColumn: column, endColumn: column },
        value: { [row]: { [column]: cell } },
      })
      await settled()
    },
    async undo() {
      const done = await commands.executeCommand(UndoCommand.id)
      await settled()
      return done
    },
    async redo() {
      const done = await commands.executeCommand(RedoCommand.id)
      await settled()
      return done
    },
    /** What the save gets from the journal. */
    saved: () => ({
      cells: toSaveEdits(editJournal),
      fills: toSaveBulkConstantFills(editJournal),
      styles: toSaveRangeStyles(editJournal),
      ops: toSaveStructuralOps(editJournal),
    }),
    journalSize: () => journalSize(editJournal),
    dispose() {
      moves.dispose()
      numberString.dispose()
      edits?.dispose()
      live.close()
      univer.dispose()
    },
  }
}

export type Book = Awaited<ReturnType<typeof openBook>>

export const span = (
  startRow: number,
  endRow: number,
  startColumn: number,
  endColumn = startColumn,
) => ({
  ...{ startRow, endRow, startColumn, endColumn },
})
