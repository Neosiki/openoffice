import { describe, expect, it } from 'vitest'

import { MAX_PATCH_ENTRY_BYTES, type WorkbookFile } from '../src/shared/desktop-api'
import {
  localizeSaveError,
  stripIpcErrorWrapper,
  unsavableSheetNotice,
} from '../src/renderer/save-actions'

describe('localizeSaveError', () => {
  it('maps user-reachable gateway errors to localized messages', () => {
    const localized = [
      'Charts or tables on "Sheet1" cannot shift here.',
      'Multi-select list rules are Univer-only and cannot be saved to xlsx — delete the rule before saving.',
      'This range has extended conditional formatting (x14) that cannot be modified yet',
      'This range has a data-bar extension format (x14) that cannot be modified yet',
      'A new pivot cannot be saved together with sheet management changes — save the pivot first.',
      'A new pivot cannot be saved together with row/column changes on its sheets — save the pivot first.',
      'A new table cannot be saved together with row/column changes on its sheet — save the table first.',
      'Defined-name edits cannot be saved together with row/column or sheet changes.',
      'The workbook changed on disk while saving — aborted.',
      'The workbook stylesheet is missing fonts, fills, or cellXfs — style edits cannot be saved.',
      'Saving would change the workbook package structure — aborted.',
      'Sheet "Sheet1" was not found in the workbook.',
      'Sheet "Data" is renamed while a new sheet takes its old name in the same save — save with the new sheet under another name first, then rename it.',
      'Only pie and doughnut charts support explosion.',
      'Converting a scatter is not supported.',
      'Replacing series on a pie is not supported.',
      "The insert would push A1048576 off the end of the sheet, and that cell isn't blank. Undo the insert to save.",
      'The process that writes the workbook ended (134).',
      'xl/worksheets/sheet1.xml is 734003200 bytes uncompressed — too large to edit. Entries above 500MB can be preserved but not patched.',
    ]
    for (const message of localized) {
      const mapped = localizeSaveError(message)
      expect(mapped, message).not.toBeNull()
      expect(mapped, message).not.toBe(message)
    }
  })

  it('names the limit of a sheet too large to save, at the open already', () => {
    const sheets = (sourceXmlBytes: number) =>
      ({ sheets: [{ sourceXmlBytes: 1_000 }, { sourceXmlBytes }] }) as unknown as WorkbookFile
    const notice = unsavableSheetNotice(sheets(MAX_PATCH_ENTRY_BYTES + 1))
    expect(notice).toContain('500')
    expect(localizeSaveError('xl/worksheets/sheet1.xml is 9 bytes — too large to edit.')).toBe(
      notice,
    )
    expect(unsavableSheetNotice(sheets(MAX_PATCH_ENTRY_BYTES))).toBeNull()
  })

  it('passes unknown messages through as null', () => {
    expect(localizeSaveError('Relationship rId9 not found.')).toBeNull()
    expect(localizeSaveError('')).toBeNull()
  })

  it('passes the pre-save disk-changed error through: main already localized it, and its Save As advice must survive', () => {
    expect(
      localizeSaveError('The workbook changed on disk after it was opened — use Save As instead.'),
    ).toBeNull()
    expect(localizeSaveError('工作簿在打开后被磁盘上的改动覆盖——请改用另存为。')).toBeNull()
  })
})

describe('stripIpcErrorWrapper', () => {
  it('unwraps Electron remote-method errors', () => {
    expect(
      stripIpcErrorWrapper(
        "Error invoking remote method 'workbook:save': Error: 工作簿在打开后被磁盘上的改动覆盖——请改用另存为。",
      ),
    ).toBe('工作簿在打开后被磁盘上的改动覆盖——请改用另存为。')
    expect(stripIpcErrorWrapper("Error invoking remote method 'workbook:save': boom")).toBe('boom')
  })

  it('leaves plain messages alone', () => {
    expect(stripIpcErrorWrapper('The workbook changed on disk while saving — aborted.')).toBe(
      'The workbook changed on disk while saving — aborted.',
    )
  })
})
