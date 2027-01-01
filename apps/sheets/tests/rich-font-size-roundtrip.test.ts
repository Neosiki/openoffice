import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyCellEditsToXlsx } from '@genoffice/xlsx-gateway/gateway/xlsx-gateway'
import { createEditJournal, recordSetRangeValues, toSaveEdits } from '../src/renderer/edit-journal'
import { toRichTextDocument } from '../src/renderer/univer-sync'
import type { WorkbookRichRun } from '../src/shared/desktop-api'
import { buildEditFixture } from './fixture-builder'

const run = (text: string, size: number): WorkbookRichRun => ({
  text,
  size,
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
})

describe('rich-text fractional font sizes', () => {
  it('keeps each original size when installing a cell without shrink-to-fit', () => {
    const document = toRichTextDocument('ab', [run('a', 10.5), run('b', 14.25)])
    expect(document?.body?.textRuns?.map((entry) => entry.ts?.fs)).toEqual([10.5, 14.25])
  })

  it('retains fractional sizes in the saved OOXML after editing rich text', async () => {
    const document = toRichTextDocument('ab', [run('a', 10.5), run('b', 14.25)])!
    // The cell editor changes one character while retaining its run formatting.
    document.body!.dataStream = 'ac\r\n'
    const journal = createEditJournal()
    recordSetRangeValues(journal, 'sheet-1', { 0: { 0: { p: document } } })
    const edits = toSaveEdits(journal)
    expect(edits[0]?.rich?.map((entry) => entry.size)).toEqual([10.5, 14.25])

    const mutation = await applyCellEditsToXlsx(
      await buildEditFixture(),
      edits.map((edit) => ({
        sheetName: 'Data',
        row: edit.row,
        column: edit.column,
        writeValue: edit.writeValue,
        cell: { value: edit.value },
        ...(edit.rich === undefined ? {} : { rich: edit.rich }),
      })),
    )
    const zip = await JSZip.loadAsync(mutation.buffer)
    const worksheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(worksheet).toContain('<sz val="10.5"/>')
    expect(worksheet).toContain('<sz val="14.25"/>')
    expect(worksheet).toContain('>c</t>')
  })

  it('still rounds scaled runs down so shrink-to-fit does not overflow', () => {
    const document = toRichTextDocument('ab', [run('a', 10.5), run('b', 14.25)], {}, 0.8)
    expect(document?.body?.textRuns?.map((entry) => entry.ts?.fs)).toEqual([8, 11])
  })

  it('keeps the shrink-to-fit lower bound and exact integer products', () => {
    const document = toRichTextDocument('ab', [run('a', 0.5), run('b', 9)], {}, 6 / 9)
    expect(document?.body?.textRuns?.map((entry) => entry.ts?.fs)).toEqual([1, 6])
  })
})
