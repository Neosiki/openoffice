/**
 * Rows and columns put in and taken out, cells merged and split, and a table cut in two
 * (studio-plugin/table-structure.mjs), run as the app's commands on the real engine and held against
 * what Hancom Hangul 2024 made of the same tables.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init from '@rhwp/core'
import { tableCommands } from '../studio-plugin/hancom-keys.mjs'
import HANGUL from './fixtures/hangul-table-structure.json'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'
import {
  FIXTURE_TABLES as TABLES,
  type Table,
  expectTable,
  fixtureTable,
  place,
  shown,
} from './table-fixture'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const COMMANDS: Record<string, string> = {
  'row above': 'table:insert-row-above',
  'row below': 'table:insert-row-below',
  'column left': 'table:insert-col-left',
  'column right': 'table:insert-col-right',
  'delete row': 'table:delete-row',
  'delete column': 'table:delete-col',
  merge: 'table:cell-merge',
  cut: 'table:split',
}

function edit(editor: TableEditor, where: string, what: string) {
  const [from, to] = where.split(':').map(place)
  if (to) editor.select(from, to)
  else editor.go(...from)
  if (COMMANDS[what]) return editor.run(COMMANDS[what])
  const [, rows, cols] = what.match(/^split (\d)×(\d)/)!
  return tableCommands.splitSelected(editor.services, {
    rows: Number(rows),
    cols: Number(cols),
    equalHeight: what.includes('equal'),
    mergeFirst: what.includes('merged'),
  })
}

describe('what Hangul makes of the same table', () => {
  it.each(HANGUL.cases as [number, string, string, null | Table | [Table, Table]][])(
    'table %i, %s: %s',
    (table, where, what, wanted) => {
      const editor = fixtureTable(table)
      const before = editor.doc.exportHwp()
      expect(edit(editor, where, what)).toBe(wanted !== null)
      if (wanted === null) {
        expect(Buffer.compare(editor.doc.exportHwp(), before)).toBe(0)
        expect(editor.said).toHaveLength(1)
        return
      }
      const isCut = Array.isArray(wanted[0])
      const [upper, lower] = (isCut ? wanted : [wanted]) as Table[]
      if (lower) {
        // the caret goes to the lower table, a paragraph further down
        expect(editor.pos).toMatchObject({ parentParaIndex: 1, cellIndex: 0 })
        expectTable(tableEditor(editor.doc, { ppi: 1, ci: 0 }), lower)
        expectTable(tableEditor(editor.doc, TABLES[table]), upper)
      } else {
        expectTable(editor, upper)
      }
      // the file opens as it was left
      expect(shown(editor.reopened())).toEqual(shown(tableEditor(editor.doc, TABLES[table])))
      editor.undo()
      expect(shown(editor)).toEqual(shown(fixtureTable(table)))
    },
  )
})

/** A table with rows as tall as given, HWPUNIT, a character or one that may break over pages. */
function tableOf(rows: number, cols: number, tall: number, asChar: boolean): TableEditor {
  const { doc, at } = documentWithTable(rows, cols)
  const editor = tableEditor(doc, at)
  const props = asChar ? { treatAsChar: true } : { treatAsChar: false, pageBreak: 2 }
  editor.wasm.setTableProperties(0, at.ppi, at.ci, props)
  const changes = editor
    .cells()
    .map(({ cellIdx, height }) => ({ cellIdx, heightDelta: tall - height }))
  editor.wasm.resizeTableCells(0, at.ppi, at.ci, changes)
  return editor
}

/** The rows draw alike in the document and in its saved file. */
function expectSavedRows(editor: TableEditor) {
  const rows = editor.rows()
  const saved = editor.reopened().rows()
  expect(saved).toHaveLength(rows.length)
  saved.forEach((height, row) => {
    expect(Math.abs(height - rows[row]), `row ${row + 1}: ${saved}, before ${rows}`).toBeLessThan(
      60,
    )
  })
}

describe.each([false, true])('rows of low text (a table as a character: %s)', (asChar) => {
  it('stay as tall as their text needs when a cell of the last row is split down', () => {
    const editor = tableOf(3, 3, 1400, asChar)
    editor.write(2, 1, '글', '글', '글')
    editor.go(2, 0)
    expect(tableCommands.splitSelected(editor.services, { rows: 2, cols: 1 })).toBe(true)
    expect(editor.rows()).toHaveLength(4)
    expectSavedRows(editor)
  })

  it('get lower when the column with the tallest cell goes', () => {
    const editor = tableOf(3, 3, 1400, asChar)
    editor.write(1, 1, '글', '글', '글', '글')
    const [first, tall, last] = editor.rows()
    expect(tall).toBeGreaterThan(5000)
    editor.go(0, 1)
    editor.run('table:delete-col')
    const rows = editor.rows()
    expect([rows[0], rows[2]]).toEqual([first, last])
    expectSavedRows(editor)
  })

  it('keep their heights when a row is put in and taken out again', () => {
    const editor = tableOf(3, 3, 1400, asChar)
    editor.write(1, 1, '글', '글', '글')
    const rows = editor.rows()
    editor.go(1, 0)
    editor.run('table:insert-row-below')
    expect(editor.rows()).toHaveLength(4)
    expectSavedRows(editor)
    editor.go(2, 0)
    editor.run('table:delete-row')
    editor.rows().forEach((height, row) => expect(Math.abs(height - rows[row])).toBeLessThan(60))
    expectSavedRows(editor)
  })
})

describe('표 나누기', () => {
  /** Where a table is drawn on its page: top and bottom, px. */
  const drawn = (editor: TableEditor, ppi: number, ci: number) => {
    const boxes = editor.wasm.getTableCellBboxes(0, ppi, ci) as Record<string, number>[]
    return [Math.min(...boxes.map(({ y }) => y)), Math.max(...boxes.map(({ y, h }) => y + h))]
  }
  const paragraphs = (editor: TableEditor) => editor.doc.getParagraphCount(0)

  it.each([
    ['a character', { treatAsChar: true }],
    ['in the flow, breaking over pages', { treatAsChar: false, pageBreak: 2 }],
  ])('puts the lower table right under the upper one (%s)', (_, props) => {
    const editor = tableOf(4, 2, 2000, false)
    const { parentParaIndex: ppi, controlIndex: ci } = editor.pos as Record<string, number>
    editor.wasm.setTableProperties(0, ppi, ci, props)
    editor.fill()
    const count = paragraphs(editor)
    const [before, rows] = [editor.texts(), editor.rows()]
    editor.go(2, 1)
    expect(editor.run('table:split')).toBe(true)
    expect(paragraphs(editor)).toBe(count + 1)
    expect(editor.pos).toMatchObject({ parentParaIndex: ppi + 1, controlIndex: 0, cellIndex: 0 })
    const lower = tableEditor(editor.doc, { ppi: ppi + 1, ci: 0 })
    expect(lower.texts()).toEqual(before.slice(2))
    const gap = drawn(editor, ppi + 1, 0)[0] - drawn(editor, ppi, ci)[1]
    expect(gap).toBeGreaterThan(0)
    // no line of text in between
    expect(gap).toBeLessThan(20)

    // 표 붙이기 makes one of them again
    const upper = tableEditor(editor.doc, { ppi, ci })
    upper.wasm.mergeTableWithNext(0, ppi, ci)
    expect(paragraphs(upper)).toBe(count)
    expect(upper.texts()).toEqual(before)
    upper.rows().forEach((height, row) => expect(Math.abs(height - rows[row])).toBeLessThan(60))
  })

  it('puts a table that may not break over pages under the other, with no line between', () => {
    const editor = tableOf(4, 2, 2000, false)
    const { parentParaIndex: ppi, controlIndex: ci } = editor.pos as Record<string, number>
    editor.wasm.setTableProperties(0, ppi, ci, { pageBreak: 0 })
    const count = paragraphs(editor)
    editor.go(2, 0)
    editor.run('table:split')
    expect(paragraphs(editor)).toBe(count + 1)
    expect(editor.pos).toMatchObject({ parentParaIndex: ppi + 1 })
    const gap = drawn(editor, ppi + 1, 0)[0] - drawn(editor, ppi, ci)[1]
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(20)
  })

  it('keeps the widths of an upper table that has fewer columns then', () => {
    // A1:B1 is merged, so the line between A and B is not used above row 2 (Hangul gives the
    // columns the widths of others there)
    const editor = fixtureTable(0)
    editor.go(1, 1)
    editor.run('table:split')
    const upper = tableEditor(editor.doc, TABLES[0])
    expect(upper.cells().map(({ width }) => width)).toEqual([12000, 9000, 6000, 8000])
    expect(upper.wasm.getTableDimensions(0, 0, 2)).toMatchObject({ rowCount: 1, colCount: 4 })
  })

  it('refuses the first row, and says so', () => {
    const editor = fixtureTable(1)
    editor.go(0, 1)
    expect(editor.run('table:split')).toBe(false)
    expect(editor.said.at(-1)).toContain('first row')
  })
})
