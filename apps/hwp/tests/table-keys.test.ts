/**
 * The keys that go from cell to cell and pick cells (studio-plugin/table-keys.mjs, table-grid.mjs),
 * pressed on the real engine and held against what Hancom Hangul 2024 did with the same keys in the
 * same tables.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init from '@rhwp/core'
import { holdsCell } from '../studio-plugin/table-grid.mjs'
import HANGUL from './fixtures/hangul-table-keys.json'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** "B3" as [row, column]. */
const place = (address: string): [number, number] => [
  Number(address.slice(1)) - 1,
  address.charCodeAt(0) - 65,
]

type TableName = keyof typeof HANGUL.tables

function editorOn(name: TableName): TableEditor {
  const { rows, cols, merged } = HANGUL.tables[name]
  const { doc, at } = documentWithTable(rows, cols)
  const editor = tableEditor(doc, at)
  if (!('empty' in HANGUL.tables[name])) editor.fill()
  for (const range of merged) {
    const [from, to] = range.split(':').map(place)
    editor.select(from, to)
    editor.run('table:cell-merge')
  }
  return editor
}

/** The cells of the block, row by row: "A2 B2 D2". */
function heldCells(editor: TableEditor): string {
  const range = editor.ih.cursor.getSelectedCellRange()
  return editor
    .cells()
    .filter((cell) => holdsCell(range, cell))
    .map(({ row, col }) => `${String.fromCharCode(65 + col)}${row + 1}`)
    .join(' ')
}

describe('the keys in a table lead where they do in Hancom Hangul 2024', () => {
  it.each(Object.keys(HANGUL.tables) as TableName[])('in the table "%s"', (name) => {
    const editor = editorOn(name)
    const made = editor.undoCount
    for (const [table, start, keys, seen, held] of HANGUL.cases) {
      if (table !== name) continue
      // Tab in the last cell adds a row; each case starts with the table as it was
      while (editor.undoCount > made) editor.undo()
      editor.go(...place(start))
      const led = keys.split(' ').map((key) => {
        editor.press(key)
        return editor.where()
      })
      expect(led.join(', '), `${start}: ${keys}`).toBe(seen)
      if (held) expect(heldCells(editor), `${start}: ${keys}`).toBe(held)
    }
  })

  it('and leave the document as it was', () => {
    const editor = editorOn('plain')
    const before = editor.doc.exportHwp()
    editor.go(1, 1)
    editor.press('alt+right', 'shift+tab', 'f5', 'f5', 'right', 'f7', 'home', 'tab', 'esc')
    expect(editor.undoCount).toBe(0)
    expect(Buffer.compare(editor.doc.exportHwp(), before)).toBe(0)
  })
})

describe('what this editor adds to them', () => {
  it('Tab in the last cell puts a row below, with the caret in its first cell', () => {
    const editor = editorOn('plain')
    editor.go(3, 3)
    editor.press('tab')
    expect(editor.rows()).toHaveLength(5)
    expect(editor.where()).toBe('A5')
    // Shift+Tab in the first cell stays there
    editor.go(0, 0)
    editor.press('shift+tab')
    expect([editor.where(), editor.rows().length]).toEqual(['A1', 5])
  })

  it('the row the keys walked along is kept through a merged cell until the caret goes elsewhere', () => {
    const editor = editorOn('square')
    // row 3 through B2:C3 comes out in D3, not in D2
    editor.go(2, 0)
    editor.press('alt+right', 'alt+right')
    expect(editor.where()).toBe('D3')
    // from the merged cell itself it is the row the cell starts in
    editor.go(1, 1)
    editor.press('alt+right')
    expect(editor.where()).toBe('D2')
  })
})
