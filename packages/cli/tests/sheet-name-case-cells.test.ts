import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

const fake = vi.hoisted(() => ({
  edits: [] as { sheetName: string }[],
}))
vi.mock('../src/formats/xlsx', async (original) => ({
  ...(await original<object>()),
  workbookSummary: async () => ({
    activeSheet: 'table',
    sheets: [{ name: 'table', rows: 2, columns: 2 }],
    definedNames: 0,
  }),
  writeWorkbook: async (_source: Buffer, edits: { sheetName: string }[], output: string) => {
    fake.edits = edits
    writeFileSync(output, 'writer output')
    return { cells: edits.length, formulas: 0, cachedValues: true }
  },
}))

describe('sheet apply --cells matches worksheet names case-insensitively', () => {
  beforeEach(() => {
    fake.edits = []
  })

  it('writes when --sheet uses a different spelling of the sheet name', async () => {
    const dir = tempDir()
    const input = join(dir, 'book.xlsx')
    const cells = join(dir, 'cells.json')
    writeFileSync(input, 'fixture')
    writeFileSync(cells, JSON.stringify([{ cell: 'A1', value: 'ok' }]))
    const r = await run(['sheet', 'apply', input, '--cells', cells, '--sheet', 'TABLE', '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(fake.edits.map((edit) => edit.sheetName)).toEqual(['table'])
  })

  it('writes when a cell entry uses a different spelling of the sheet name', async () => {
    const dir = tempDir()
    const input = join(dir, 'book.xlsx')
    const cells = join(dir, 'cells.json')
    writeFileSync(input, 'fixture')
    writeFileSync(cells, JSON.stringify([{ sheet: 'TABLE', cell: 'A1', value: 'ok' }]))
    const r = await run(['sheet', 'apply', input, '--cells', cells, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(fake.edits.map((edit) => edit.sheetName)).toEqual(['table'])
  })

  it('still refuses a name that is not on the workbook', async () => {
    const dir = tempDir()
    const input = join(dir, 'book.xlsx')
    const cells = join(dir, 'cells.json')
    writeFileSync(input, 'fixture')
    writeFileSync(cells, JSON.stringify([{ cell: 'A1', value: 'no' }]))
    const r = await run(['sheet', 'apply', input, '--cells', cells, '--sheet', 'Missing', '--json'])
    expect(r.code, r.stdout).toBe(1)
    expect(r.json().error).toBe('sheet_not_found')
    expect(fake.edits).toEqual([])
  })
})
