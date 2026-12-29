/**
 * 표 붙이기 (studio-plugin/table-structure.mjs joinPlan and layJoined), run as the app's command on
 * the real engine and held against what Hancom Hangul 2024 made of the same pairs of tables. The
 * engine alone puts the lower table's columns under the upper one's by their numbers; Hangul opens
 * a file with such a table of uneven rows as one of a single cell.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { type TableEditor, type TablePlace, bridgeOf, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const BLANK = join(import.meta.dirname, '../src/renderer/assets/blank.hwp')

/** The columns of a new table made as wide as asked for, and a name in each cell. */
function shape(editor: TableEditor, widths: number[], name: string) {
  const { parentParaIndex: ppi, controlIndex: ci } = editor.pos as Record<string, number>
  const sizes = editor.cells().map(({ cellIdx, col, width, height }) => ({
    cellIdx,
    widthDelta: widths[col] - width,
    heightDelta: 2000 - height,
  }))
  editor.wasm.resizeTableCells(0, ppi, ci, sizes)
  for (const { cellIdx, row, col } of editor.cells()) {
    editor.wasm.insertTextInCell(0, ppi, ci, cellIdx, 0, 0, `${name}${row}${col}`)
  }
}

/** Two tables of two rows one under the other, with these paragraphs in between; the caret in the upper. */
function pair(upper: number[], lower: number[], between: string[] = [], props: object = {}) {
  const doc = new HwpDocument(readFileSync(BLANK))
  const wasm = bridgeOf(doc)
  const make = (para: number, widths: number[], name: string): TablePlace => {
    const { paraIdx: ppi, controlIdx: ci } = wasm.createTable(0, para, 0, 2, widths.length)
    wasm.setTableProperties(0, ppi, ci, { treatAsChar: false, pageBreak: 2, ...props })
    shape(tableEditor(doc, { ppi, ci }), widths, name)
    return { ppi, ci }
  }
  const first = make(0, upper, 'u')
  // the engine makes a blank paragraph after a table: it takes the lower one
  let at = first.ppi + 1
  for (const text of between) {
    if (text) wasm.insertText(0, at, 0, text)
    wasm.splitParagraph(0, at, text.length)
    at += 1
  }
  const second = make(at, lower, 'v')
  if (second.ppi > at) wasm.mergeParagraph(0, second.ppi)
  const editor = tableEditor(doc, first)
  return { editor, lower: tableEditor(doc, { ppi: at, ci: 0 }), count: wasm.getParagraphCount(0) }
}

/** What each cell holds, in the engine's order. */
const texts = (editor: TableEditor) => {
  const { parentParaIndex: ppi, controlIndex: ci } = editor.pos as Record<string, number>
  return editor
    .cells()
    .map(({ cellIdx }) => editor.wasm.getTextInCell(0, ppi, ci, cellIdx, 0, 0, 99) as string)
}

/** The cells of a row as [column, columns, width]. */
const row = (editor: TableEditor, at: number) =>
  editor
    .cells()
    .filter((cell) => cell.row === at)
    .map(({ col, colSpan, width }) => [col, colSpan, width])

/** Every row reaches over all the columns: a table that is not so Hangul cannot read. */
function expectEvenRows(editor: TableEditor) {
  const cells = editor.cells()
  const count = Math.max(...cells.map(({ col, colSpan }) => col + colSpan))
  for (let at = 0; at < editor.rows().length; at += 1) {
    const spans = cells.filter((cell) => cell.row <= at && at < cell.row + cell.rowSpan)
    expect(spans.reduce((sum, { colSpan }) => sum + colSpan, 0)).toBe(count)
  }
}

describe('표 붙이기', () => {
  // the last cells of the narrower table: Hangul draws them to the edge too, and leaves their old
  // width (20000, 10000) in the file
  it.each([
    [
      'lines of their own',
      [10000, 20000],
      [7000, 9000, 14000],
      [
        [0, 2, 10000],
        [2, 2, 20000],
      ],
      [
        [0, 1, 7000],
        [1, 2, 9000],
        [3, 1, 14000],
      ],
    ],
    [
      'the upper one narrower',
      [10000, 20000],
      [15000, 15000, 10000],
      [
        [0, 1, 10000],
        [1, 3, 30000],
      ],
      [
        [0, 2, 15000],
        [2, 1, 15000],
        [3, 1, 10000],
      ],
    ],
    [
      'the lower one narrower',
      [15000, 15000],
      [10000, 10000],
      [
        [0, 2, 15000],
        [2, 1, 15000],
      ],
      [
        [0, 1, 10000],
        [1, 2, 20000],
      ],
    ],
    [
      'three columns over two',
      [9000, 9000, 9000],
      [13500, 13500],
      [
        [0, 1, 9000],
        [1, 2, 9000],
        [3, 1, 9000],
      ],
      [
        [0, 2, 13500],
        [2, 2, 13500],
      ],
    ],
    [
      'lines the eye does not tell apart',
      [10000, 20000],
      [10010, 19990],
      [
        [0, 1, 10000],
        [1, 1, 20000],
      ],
      [
        [0, 1, 10000],
        [1, 1, 20000],
      ],
    ],
  ])('keeps the columns of both: %s', (_, upper, lower, above, under) => {
    for (const treatAsChar of [false, true]) {
      const { editor, lower: other } = pair(upper, lower, [], { treatAsChar })
      const names = [...texts(editor), ...texts(other)]
      const heights = [...editor.rows(), ...other.rows()]
      expect(editor.run('table:attach')).toBe(true)
      expect([0, 1, 2, 3].map((at) => row(editor, at))).toEqual([above, above, under, under])
      expect(texts(editor)).toEqual(names)
      editor.rows().forEach((height, at) => expect(Math.abs(height - heights[at])).toBeLessThan(60))
      expectEvenRows(editor)
      const { ppi, ci } = { ppi: editor.pos.parentParaIndex, ci: editor.pos.controlIndex }
      const saved = new HwpDocument(editor.doc.exportHwp())
      const opened = tableEditor(saved, { ppi: ppi as number, ci: ci as number })
      expect(opened.cells()).toEqual(editor.cells())
      expect(opened.rows()).toEqual(editor.rows())
    }
  })

  it.each([
    ['nothing', []],
    ['a blank line', ['']],
    ['blank lines and spaces', ['', '  ', '']],
  ])('joins over %s, in one undo step, with the caret in its cell', (_, between) => {
    const { editor, count } = pair([10000, 20000], [10000, 20000], between)
    editor.go(1, 1)
    const { pos } = editor
    expect(editor.run('table:attach')).toBe(true)
    expect(editor.undoCount).toBe(1)
    expect(editor.pos).toBe(pos)
    expect(editor.rows()).toHaveLength(4)
    expect(editor.doc.getParagraphCount(0)).toBe(count - 1 - between.length)
  })

  it('does it on a selected table too', () => {
    const { editor } = pair([10000, 20000], [15000, 15000])
    editor.selectTable()
    expect(editor.run('table:attach')).toBe(true)
    expect(editor.rows()).toHaveLength(4)
  })

  it('wraps the text of a last cell that gets wider', () => {
    const { editor } = pair([10000, 5000], [20000, 20000])
    const { parentParaIndex: ppi, controlIndex: ci } = editor.pos as Record<string, number>
    editor.wasm.insertTextInCell(0, ppi, ci, 1, 0, 0, 'one two three four five six ')
    const tall = editor.rows()[0]
    editor.run('table:attach')
    expect(editor.rows()[0]).toBeLessThan(tall - 1000)
  })

  it('leaves the two alone where it cannot, and says why', () => {
    // what is said goes to the editor made last, the lower table's
    const text = pair([10000, 20000], [10000, 20000], ['between'])
    expect(text.editor.run('table:attach')).toBe(false)
    expect(text.lower.said).toEqual([expect.stringContaining('between them')])

    const { editor, lower } = pair([10000, 20000], [10000, 20000])
    expect(lower.run('table:attach')).toBe(false)
    expect(lower.said.at(-1)).toContain('no table below')

    const { parentParaIndex: ppi, controlIndex: ci } = lower.pos as Record<string, number>
    editor.wasm.setTableProperties(0, ppi, ci, { hasCaption: true })
    const before = editor.doc.exportHwp()
    expect(editor.run('table:attach')).toBe(false)
    expect(lower.said.at(-1)).toContain('caption')
    expect(editor.doc.exportHwp()).toEqual(before)
  })

  it('joins two tables inside a cell, and the cell around them stays', () => {
    const doc = new HwpDocument(readFileSync(BLANK))
    const wasm = bridgeOf(doc)
    const { paraIdx: ppi, controlIdx: ci } = wasm.createTable(0, 0, 0, 1, 1)
    const cell = (cellParaIndex: number) => [{ controlIndex: ci, cellIndex: 0, cellParaIndex }]
    const make = (para: number, colWidths: number[]) =>
      wasm.createTableInCellByPath(0, ppi, cell(para), 0, {
        rowCount: 2,
        colCount: colWidths.length,
        colWidths,
      }).cellParaIdx as number
    const upper = make(0, [10000, 20000])
    make(upper + 1, [7000, 9000, 14000])
    const editor = tableEditor(doc, { ppi, ci: 0, above: cell(upper) })
    expect(editor.run('table:attach')).toBe(true)
    expect([0, 2].map((at) => row(editor, at))).toEqual([
      [
        [0, 2, 10000],
        [2, 2, 20000],
      ],
      [
        [0, 1, 7000],
        [1, 2, 9000],
        [3, 1, 14000],
      ],
    ])
    expectEvenRows(editor)
    expect(wasm.getTableDimensions(0, ppi, ci)).toMatchObject({ rowCount: 1, colCount: 1 })
  })
})
