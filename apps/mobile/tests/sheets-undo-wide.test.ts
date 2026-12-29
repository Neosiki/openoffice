// Undo of an edit to more cells than the phone keeps in its grid. Of a large workbook only the
// rows about the screen are there, and Univer's undo takes the others for empty cells: saved like
// that, they would be emptied in the file.
import { ICommandService, RedoCommand, UndoCommand } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import {
  journalSize,
  toSaveEdits,
  toSaveStructuralOps,
} from '../../sheets/src/renderer/edit-journal'
import { boot, settle } from './helpers/sheetsToolbarBoot'

const ROWS = 9_000

/** A workbook of 9,000 rows, 20 of them in the grid. */
function open() {
  const booted = boot({ preloadComplete: false })
  const { state, sheet, runtime } = booted
  ;(state as { formulaMode: boolean }).formulaMode = false
  Object.assign(state.file.sheets[0]!, { rowCount: ROWS })
  runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-worksheet-row-count', {
    unitId: booted.workbook.getId(),
    subUnitId: sheet.getSheetId(),
    rowCount: ROWS,
  })
  const commands = booted.univer.__getInjector().get(ICommandService)
  const run = async (id: string, params?: object) => {
    await commands.executeCommand(id, params)
    await settle()
  }
  return { ...booted, run, journal: state.editJournal }
}

describe('undo in a workbook of which the grid holds a part', () => {
  it('of a format for whole columns leaves nothing to save', async () => {
    const { workbook, sheet, journal, toolbar, run, uninstall, univer } = open()
    const emptied = () => toSaveEdits(journal).filter((edit) => edit.writeValue)
    try {
      workbook.setActiveRange(sheet.getRange(`A1:B${ROWS}`))
      toolbar.run('bold')
      await settle()
      const count = journalSize(journal)
      expect(count).toBeGreaterThan(0)
      expect(emptied()).toHaveLength(0)

      await run(UndoCommand.id)
      expect(emptied()).toHaveLength(0)
      expect(journalSize(journal)).toBe(0)

      await run(RedoCommand.id)
      expect(emptied()).toHaveLength(0)
      expect(journalSize(journal)).toBe(count)
    } finally {
      uninstall()
      univer.dispose()
    }
  }, 180_000)

  it('of deleted rows takes the deletion back, and does not write the rows anew', async () => {
    const { workbook, sheet, state, journal, run, uninstall, univer } = open()
    try {
      const at = { unitId: workbook.getId(), subUnitId: sheet.getSheetId() }
      await run('sheet.command.remove-row', {
        ...at,
        range: { startRow: 10, endRow: 8_009, startColumn: 0, endColumn: 7 },
      })
      expect(toSaveStructuralOps(journal)).toMatchObject([
        { kind: 'remove-rows', index: 10, count: 8_000 },
      ])

      await run(UndoCommand.id)
      expect(toSaveStructuralOps(journal)).toEqual([])
      expect(toSaveEdits(journal)).toEqual([])
      expect(journalSize(journal)).toBe(0)
      // What came back is read from the file: the grid had but a part of it.
      expect(state.loadedRanges.has(at.subUnitId)).toBe(false)
    } finally {
      uninstall()
      univer.dispose()
    }
  }, 180_000)
})
