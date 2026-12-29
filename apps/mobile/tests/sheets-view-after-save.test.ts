// A save opens the saved file in place of the workbook. The person stays where they were: on the
// sheet, at the cell, and with the same rows in sight.
import { ISheetSelectionRenderService } from '@univerjs/sheets-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { closeGrids, openGrid } from './helpers/sheetsPhoneGrid'

afterEach(closeGrids)

async function reopened(view: Parameters<Awaited<ReturnType<typeof openGrid>>['grid']['load']>[1]) {
  const { grid, state } = await openGrid({ protect: false })
  const file = structuredClone(state.file) as WorkbookFile
  const one = { ...file.sheets[0]!, comments: [] }
  const two = { ...one, id: 'sheet-2', name: 'Two', rowCount: 400 }
  await grid.load({ ...file, sheets: [one, two] } as WorkbookFile, view)
  const workbook = grid.runtime.univerAPI.getActiveWorkbook()!
  const range = workbook.getActiveRange()
  const render = grid.runtime.univer
    .__getInjector()
    .get(IRenderManagerService)
    .getRenderById(workbook.getId())
  return {
    sheet: workbook.getActiveSheet().getSheetId(),
    cell: range?.getA1Notation(),
    frames: render?.with(ISheetSelectionRenderService).getSelectionControls().length,
  }
}

describe('where a workbook is shown after a save', { timeout: 60_000 }, () => {
  it('is the sheet and the cell one was at', async () => {
    const at = await reopened({
      sheetId: 'sheet-2',
      row: 210,
      column: 2,
      viewRow: 200,
      viewColumn: 0,
    })
    expect(at).toMatchObject({ sheet: 'sheet-2', cell: 'C211', frames: 1 })
  })

  it('is the start when that sheet is gone, and for a file that is opened anew', async () => {
    const gone = { sheetId: 'sheet-9', row: 5, column: 5, viewRow: 4, viewColumn: 0 }
    expect((await reopened(gone)).sheet).toBe('sheet-1')
    expect((await reopened(null)).sheet).toBe('sheet-1')
  })
})
