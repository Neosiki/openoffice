import { describe, expect, it } from 'vitest'

import { createEditJournal, recordPageSetup } from '../src/renderer/edit-journal'
import {
  handlePageLayoutCommand,
  type PageLayoutContext,
} from '../src/renderer/page-layout-actions'
import {
  PAGE_SETUP_UNDO_COMMAND_ID,
  type PageSetupUndoParams,
} from '../src/renderer/page-setup-undo'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

/// Regression test for a bug where most Page Setup commands (orientation,
/// margins, paper size, scale, fit-to-page, gridlines, headings, print
/// titles) never registered an undo/redo entry at all: `record()` only
/// called `pushUndo` when its caller passed an `effectiveBefore`, and every
/// one of these call sites omitted it, so Ctrl+Z silently did nothing after
/// changing them (only Print Area and manual page breaks were undoable).

type UndoStackItem = {
  unitID: string
  undoMutations: { id: string; params: PageSetupUndoParams }[]
  redoMutations: { id: string; params: PageSetupUndoParams }[]
}

function buildHarness(sheetId: string, sessionId: string) {
  const undoStack: UndoStackItem[] = []
  const commands = new Map<string, (accessor: unknown, params?: PageSetupUndoParams) => boolean>()
  const runtime = {
    univerAPI: {
      getActiveWorkbook: () => ({
        getId: () => 'unit-1',
        getActiveSheet: () => ({ getSheetId: () => sheetId }),
        getActiveRange: () => undefined,
      }),
    },
    univer: {
      __getInjector: () => ({
        get: () => ({
          registerCommand: (cmd: {
            id: string
            handler: (accessor: unknown, params?: PageSetupUndoParams) => boolean
          }) => {
            commands.set(cmd.id, cmd.handler)
          },
          pushUndoRedo: (item: UndoStackItem) => {
            undoStack.push(item)
          },
        }),
      }),
    },
  } as unknown as UniverRuntime

  const state = {
    file: { sessionId, sheets: [] },
    editJournal: createEditJournal(),
    sheetFilePageSetups: new Map(),
  } as unknown as LazyWorkbookState

  const ctx: PageLayoutContext = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: state },
    setMessage: () => undefined,
    setPendingEdits: () => undefined,
    runOps: async () => ({ ok: true }),
  }

  return { ctx, state, undoStack, commands }
}

describe('handlePageLayoutCommand page-setup undo registration', () => {
  it('registers an undoable entry for an orientation change, reverting to the prior value', async () => {
    const { ctx, state, undoStack, commands } = buildHarness('sheet-1', 'sess-1')
    recordPageSetup(state.editJournal, 'sheet-1', { orientation: 'portrait', paperSize: 9 })

    handlePageLayoutCommand(ctx, 'orientation:landscape')
    // record() pushes the undo entry inside the runOps(...).then(...) callback.
    await Promise.resolve()
    await Promise.resolve()

    expect(undoStack).toHaveLength(1)
    const params = undoStack[0]!.undoMutations[0]!.params
    expect(params.effectiveBefore).toEqual({ orientation: 'portrait' })
    expect(params.after).toEqual({ orientation: 'landscape' })
    expect(params.journalBefore).toEqual({ orientation: 'portrait', paperSize: 9 })

    // Undoing (as Ctrl+Z would, via the registered command) restores it.
    const handler = commands.get(PAGE_SETUP_UNDO_COMMAND_ID)!
    expect(handler(null, params)).toBe(true)
    expect(state.editJournal.pageSetup.get('sheet-1')).toEqual({
      orientation: 'portrait',
      paperSize: 9,
    })
  })

  it('registers an undoable entry for print gridlines toggling', async () => {
    const { ctx, state, undoStack } = buildHarness('sheet-1', 'sess-1')

    handlePageLayoutCommand(ctx, 'print-gridlines:1')
    await Promise.resolve()
    await Promise.resolve()

    expect(undoStack).toHaveLength(1)
    const params = undoStack[0]!.undoMutations[0]!.params
    // No prior journal entry and no file original: resolves to Excel's own
    // default (gridlines off) rather than leaving an unusable `undefined`.
    expect(params.effectiveBefore).toEqual({ printGridlines: false })
    expect(params.after).toEqual({ printGridlines: true })
    expect(state.editJournal.pageSetup.size).toBe(0)
  })

  it('registers an undoable entry for clearing print titles (the recordDirect path)', () => {
    const { ctx, state, undoStack } = buildHarness('sheet-1', 'sess-1')
    recordPageSetup(state.editJournal, 'sheet-1', { printTitles: '1:3' })

    handlePageLayoutCommand(ctx, 'print-titles:clear')
    // recordDirect() applies and pushes synchronously, no op round-trip.

    expect(undoStack).toHaveLength(1)
    const params = undoStack[0]!.undoMutations[0]!.params
    expect(params.effectiveBefore).toEqual({ printTitles: '1:3' })
    expect(state.editJournal.pageSetup.get('sheet-1')).toEqual({ printTitles: null })
  })
})
