/**
 * Undo puts the edit journal back as well as the grid: an undone edit must be
 * no edit at all when the workbook is saved.
 */
import { ICommandService, LocaleType, LogLevel, Univer } from '@univerjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createEditJournal,
  nothingReplaced,
  recordSetRangeValues,
  toSaveEdits,
  type EditJournal,
} from '../src/renderer/edit-journal'
import { FormulaRuns } from '../src/renderer/formula-runs'
import { carriableSuffix, type CarriedUndoItem } from '../src/renderer/undo-carry'
import {
  installUndoJournal,
  isRestoredContent,
  restoring,
  undoStepAfterSave,
} from '../src/renderer/undo-journal'
import {
  undoItemHook,
  type LazyWorkbookState,
  type UniverRuntime,
} from '../src/renderer/univer-state'

const UNIT = 'file-abc'
const SHEET = 's1'

interface Step {
  id: string
  params?: unknown
}

let dispose: () => void
let commands: ICommandService
let state: LazyWorkbookState
const onRestored = vi.fn()

beforeEach(() => {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  commands = univer.__getInjector().get(ICommandService)
  state = {
    file: { sha256: 'abc', sheets: [{ id: SHEET, name: 'Data', rowCount: 100, columnCount: 4 }] },
    editJournal: createEditJournal(),
    flags: { preloadComplete: true, preloadRunning: false },
    loadedRanges: new Map([[SHEET, { startRow: 0, endRow: 3, startColumn: 0, endColumn: 3 }]]),
  } as unknown as LazyWorkbookState
  onRestored.mockReset()
  const hook = installUndoJournal({
    runtime: { univer } as unknown as UniverRuntime,
    lazyWorkbookRef: { current: state },
    onRestored,
  })
  dispose = () => hook.dispose()
})
afterEach(() => dispose())

type Cells = Record<number, Record<number, object | null>>

/** A command as the app journals it, and the undo step Univer pushes for it. */
function edit(cellValue: Cells, unitID = UNIT): CarriedUndoItem & { undoMutations: Step[] } {
  const journal = state.editJournal
  journal.replaced ??= nothingReplaced()
  recordSetRangeValues(journal, SHEET, cellValue)
  const mutation = {
    id: 'sheet.mutation.set-range-values',
    params: { unitId: unitID, subUnitId: SHEET, cellValue },
  }
  const item = { unitID, undoMutations: [] as Step[], redoMutations: [mutation] }
  undoItemHook.current!(item)
  return item
}

function undo(item: { undoMutations: readonly Step[] }): void {
  for (const step of item.undoMutations) {
    commands.syncExecuteCommand(step.id, step.params as object)
  }
}

const saved = (journal: EditJournal = state.editJournal) =>
  toSaveEdits(journal).map(({ row, column, writeValue, value, formula }) => ({
    row,
    column,
    ...(writeValue ? { value, formula } : {}),
  }))

describe('undoing an edit of cells', () => {
  it('leaves nothing to save for a cell that was untouched before', () => {
    const item = edit({ 0: { 0: { v: 'typed' } } })
    expect(saved()).toHaveLength(1)
    undo(item)
    expect(saved()).toEqual([])
    expect(onRestored).toHaveBeenCalledWith([])
  })

  it('goes back to the edit before it, not to what the file holds', () => {
    edit({ 0: { 0: { v: 'first' } } })
    const second = edit({ 0: { 0: { v: 'second' }, 1: { v: 2 } } })
    undo(second)
    expect(saved()).toEqual([{ row: 0, column: 0, value: 'first', formula: undefined }])
  })

  it('puts an entry back where it was among the others', () => {
    edit({ 0: { 0: { v: 1 }, 1: { v: 2 }, 2: { v: 3 } } })
    const before = saved()
    const second = edit({ 0: { 1: { v: 'second' } }, 1: { 0: { v: 'new' } } })
    undo(second)
    expect(saved()).toEqual(before)
  })

  it('keeps the protection of a cell, which has no undo of its own', () => {
    const item = edit({ 0: { 0: { v: 'typed' } } })
    const cells = state.editJournal.cells.get(SHEET)!
    cells.set('0:0', { ...cells.get('0:0')!, style: { protectionLocked: false } })
    undo(item)
    expect(toSaveEdits(state.editJournal)).toEqual([
      expect.objectContaining({ writeValue: false, style: { protectionLocked: false } }),
    ])
  })

  it('names the sheets whose cells the grid may not have held', () => {
    state.flags.preloadComplete = false
    const item = edit({ 5: { 0: { v: 1 } } })
    undo(item)
    expect(onRestored).toHaveBeenCalledWith([SHEET])
    expect(saved()).toEqual([])
    // only the journal knows what such cells held, so the step ends with the session
    expect(carriableSuffix([item])).toEqual([])
  })

  it('goes on after a save where the grid held the cells, or there was nothing to hold', () => {
    state.flags.preloadComplete = false
    const inWindow = edit({ 3: { 3: { v: 1 } } })
    const pastData = edit({ 100: { 0: { v: 1 } }, 2: { 4: { v: 2 } } })
    expect(carriableSuffix([inWindow, pastData])).toEqual([inWindow, pastData])
    undo(pastData)
    undo(inWindow)
    expect(onRestored.mock.calls).toEqual([[[]], [[]]])
    expect(saved()).toEqual([])
  })

  it('can be carried over a save when the grid held every cell', () => {
    const item = edit({ 5: { 0: { v: 1 } } })
    expect(carriableSuffix([item])).toEqual([item])
    const after = item.undoMutations.map(undoStepAfterSave)
    // the journal of the saved file starts empty: nothing to put back there
    expect(after.every((step) => step === undefined)).toBe(true)
    expect(undoStepAfterSave(item.redoMutations[0]!)).toBe('as-is')
  })

  it('leaves steps of other documents, as the formula bar has, alone', () => {
    const item = edit({ 0: { 0: { v: 1 } } }, 'formula-bar')
    expect(item.undoMutations).toEqual([])
  })

  it('does nothing once another workbook is open', () => {
    const item = edit({ 0: { 0: { v: 'typed' } } })
    const journal = state.editJournal
    dispose()
    const hook = installUndoJournal({
      runtime: {
        univer: { __getInjector: () => ({ get: () => commands }) },
      } as unknown as UniverRuntime,
      lazyWorkbookRef: { current: { ...state, editJournal: createEditJournal() } },
      onRestored,
    })
    dispose = () => hook.dispose()
    undo(item)
    expect(saved(journal)).toHaveLength(1)
    expect(onRestored).not.toHaveBeenCalled()
  })
})

describe('undoing a change of formulas', () => {
  /** A column of filled-down formulas as live-formulas holds them. */
  function formulas(count: number) {
    const before = new FormulaRuns()
    before.put(2, [{ column: 2, row: 0, count, text: '=A1*2' }])
    const returned = [...before.runs()].map((run) => ({ sheetId: SHEET, run }))
    const live = {
      takeBefore: vi.fn(() => ({ before: new Map([[SHEET, before.snapshot()]]), taken: [] })),
      handBack: vi.fn(),
      restore: vi.fn(() => returned),
    }
    state.live = live as never
    const item = { unitID: UNIT, undoMutations: [] as Step[], redoMutations: [] }
    undoItemHook.current!(item)
    return { item, live }
  }

  it('puts the texts back without an edit while the file is unchanged', () => {
    const { item, live } = formulas(3)
    undo(item)
    expect(live.restore).toHaveBeenCalledOnce()
    expect(saved()).toEqual([])
  })

  it('writes them as an edit once the change has been saved', () => {
    const { item } = formulas(3)
    undo({ undoMutations: item.undoMutations.map((step) => undoStepAfterSave(step) as Step) })
    expect(saved()).toEqual([
      { row: 0, column: 2, value: null, formula: '=A1*2' },
      { row: 1, column: 2, value: null, formula: '=A2*2' },
      { row: 2, column: 2, value: null, formula: '=A3*2' },
    ])
    expect(onRestored).toHaveBeenCalledWith([])
  })

  it('writes a long column as one filled range', () => {
    const { item } = formulas(5_000)
    undo({ undoMutations: item.undoMutations.map((step) => undoStepAfterSave(step) as Step) })
    expect(state.editJournal.bulkConstantFills.get(SHEET)).toEqual([
      expect.objectContaining({ startRow: 0, endRow: 4_999, startColumn: 2, formula: '=A1*2' }),
    ])
    expect(saved()).toEqual([])
  })
})

describe('lines that come back with an undo', () => {
  it('are marked while their cells are written, which are not edits', () => {
    const item = {
      unitID: UNIT,
      undoMutations: [{ id: 'sheet.mutation.insert-row' }] as Step[],
      redoMutations: [],
    }
    undoItemHook.current!(item)
    expect(item.undoMutations).toHaveLength(3)
    const [start, , end] = item.undoMutations
    commands.syncExecuteCommand(start!.id, start!.params as object)
    restoring.spans.push({ sheetId: SHEET, axis: 'row', start: 2, end: 3 })
    expect(isRestoredContent(SHEET, { 2: { 0: {} }, 3: { 4: {} } })).toBe(true)
    // a write that reaches past the lines is one of the user's
    expect(isRestoredContent(SHEET, { 3: { 0: {} }, 4: { 0: {} } })).toBe(false)
    expect(isRestoredContent('other', { 2: { 0: {} } })).toBe(false)
    commands.syncExecuteCommand(end!.id, end!.params as object)
    expect(isRestoredContent(SHEET, { 2: { 0: {} } })).toBe(false)
  })
})
