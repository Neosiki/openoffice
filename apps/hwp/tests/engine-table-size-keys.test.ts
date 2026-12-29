/**
 * The keys that size rows, columns and cells (Ctrl, Alt and Shift with an arrow, H and W), on the
 * real engine and as the app registers them. What they come to is Hancom Hangul 2024's: the row
 * heights are held against what it left in its own files (fixtures/hangul-row-sizes.json), and
 * every table has to draw the same once it was saved and opened again.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { planRows } from '../studio-plugin/table-structure.mjs'
import HANGUL from './fixtures/hangul-row-sizes.json'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** One press of a size key: 1 mm. */
const STEP = 283

type Place = [number, number]
type Merge = [Place, Place]

/** A 3×3 table, taller than its text asks, with cells merged as given. */
function tableOf({ merges = [] as Merge[], asChar = false, tall = 3000 } = {}): TableEditor {
  const { doc, at } = documentWithTable(3, 3)
  const editor = tableEditor(doc, at)
  editor.wasm.setTableProperties(0, at.ppi, at.ci, { treatAsChar: asChar })
  const cells = editor.cells()
  editor.wasm.resizeTableCells(
    0,
    at.ppi,
    at.ci,
    cells.map(({ cellIdx, height }) => ({ cellIdx, heightDelta: tall - height })),
  )
  for (const [from, to] of merges) {
    editor.select(from, to)
    editor.run('table:cell-merge')
  }
  return editor
}

const LAYOUTS: Record<string, Merge[]> = {
  plain: [],
  'merged across the top': [
    [
      [0, 0],
      [0, 1],
    ],
  ],
  'merged down the right': [
    [
      [1, 2],
      [2, 2],
    ],
  ],
  'merged both ways': [
    [
      [0, 0],
      [0, 1],
    ],
    [
      [1, 2],
      [2, 2],
    ],
  ],
  'merged 2×2': [
    [
      [0, 0],
      [1, 1],
    ],
  ],
}
/** Each layout in a table treated as a character and in one that is not. */
const TABLES = Object.entries(LAYOUTS).flatMap(([name, merges]) =>
  [false, true].map((asChar) => ({
    name: name + (asChar ? ', as a character' : ''),
    merges,
    asChar,
  })),
)

/** How wide the cells of each row are, from the left. */
const widths = (editor: TableEditor): number[][] => {
  const rows: number[][] = []
  for (const cell of editor.cells()) (rows[cell.row] ??= []).push(cell.width)
  return rows
}
const sum = (numbers: number[]) => numbers.reduce((all, one) => all + one, 0)

/** The same cells at the same sizes in the saved file. */
function expectSavedAlike(editor: TableEditor) {
  const saved = editor.reopened()
  expect(saved.grid()).toBe(editor.grid())
  expect(widths(saved)).toEqual(widths(editor))
  const rows = editor.rows()
  saved.rows().forEach((height, row) => {
    expect(Math.abs(height - rows[row]), `row ${row}: ${height}, ${rows[row]}`).toBeLessThan(60)
  })
}

/** Rows as tall as given, to a pixel. */
function expectRows(editor: TableEditor, wanted: number[]) {
  const rows = editor.rows()
  expect(rows).toHaveLength(wanted.length)
  rows.forEach((height, row) => {
    expect(Math.abs(height - wanted[row]), `rows ${rows} not ${wanted}`).toBeLessThan(40)
  })
}

describe('the heights Hangul gives its rows', () => {
  it.each(HANGUL.cases)('$after', ({ was, merged, rows, against, step, presses, after }) => {
    const cells = [
      ...was.map((_, row) => ({ first: row, end: row + 1, need: HANGUL.oneLine })),
      { first: merged[0], end: merged[1] + 1, need: HANGUL.manyLines },
    ]
    let now = was
    for (let i = 0; i < presses; i += 1) {
      now = planRows(cells, now, new Map(rows.map((row) => [row, step])), against)
    }
    // Hangul's own numbers are a unit off here and there
    now.forEach((height, row) => expect(Math.abs(height - after[row])).toBeLessThanOrEqual(1))
  })
})

describe.each(TABLES)('in a table $name', ({ merges, asChar }) => {
  it('Ctrl+arrow sizes the lines of the block, and the table with them', () => {
    const editor = tableOf({ merges, asChar })
    const total = sum(widths(editor)[0])
    editor.go(2, 1)
    editor.press('f5', 'ctrl+right', 'ctrl+right')
    expect(sum(widths(editor)[0])).toBe(total + 2 * STEP)
    editor.press('ctrl+left')
    expect(sum(widths(editor)[0])).toBe(total + STEP)
    expect(widths(editor)[2][1]).toBe(widths(editor)[2][0] + STEP)
    editor.press('ctrl+down', 'ctrl+down')
    expect(editor.where()).toBe('B3 cell')
    const [first] = editor.rows()
    expect(first).toBeLessThan(3040)
    expect(sum(editor.rows())).toBeGreaterThan(9000 + STEP)
    expect(editor.undoCount).toBeGreaterThan(4)
    expectSavedAlike(editor)
  })

  it('Alt+arrow moves the line after the cell, and the table keeps its size', () => {
    const editor = tableOf({ merges, asChar })
    const [wide, tall] = [sum(widths(editor)[0]), sum(editor.rows())]
    const before = widths(editor)[2][0]
    editor.go(2, 0)
    editor.press('f5', 'alt+right', 'alt+right')
    expect(widths(editor)[2][0]).toBe(before + 2 * STEP)
    expect(sum(widths(editor)[0])).toBe(wide)
    editor.go(0, 2)
    editor.press('f5', 'alt+down')
    const [first, second] = editor.rows()
    expect(first - second).toBeGreaterThan(2 * STEP - 80)
    expect(Math.abs(sum(editor.rows()) - tall)).toBeLessThan(60)
    expectSavedAlike(editor)
  })

  it('H and W without a block of cells to share leave no undo step', () => {
    const editor = tableOf({ merges, asChar })
    const steps = editor.undoCount
    editor.go(2, 0)
    editor.press('f5', 'h', 'w')
    expect(editor.undoCount).toBe(steps)
  })
})

describe('Ctrl+arrow', () => {
  it.each([false, true])('leaves a row to its text (as a character: %s)', (asChar) => {
    // typed before the key, in a saved document, and taken out after it
    const editor = tableOf({ asChar, tall: 1800 }).reopened()
    const { wasm, pos } = editor
    const heights = () => editor.cells().map(({ height }) => height)
    const stored = heights()
    editor.write(2, 1, '하나', '둘', '셋', '넷', '다섯')
    expect(editor.rows()[2]).toBeGreaterThan(5000)
    editor.select([0, 0], [0, 0])
    editor.press('ctrl+down')
    // the cells of the rows it did not touch store what they did
    expect(heights().slice(3)).toEqual(stored.slice(3))
    const path = [{ controlIndex: pos.controlIndex, cellIndex: 7, cellParaIndex: 0 }]
    wasm.deleteRangeInCellByPath(0, pos.parentParaIndex, JSON.stringify(path), 0, 0, 4, 2)
    expectRows(editor, [1800 + STEP, 1800, 1800])
  })

  it('lets no row get lower than its text, and does nothing then', () => {
    for (const asChar of [false, true]) {
      const editor = tableOf({ asChar, tall: 1800 })
      editor.write(1, 1, '글', '글')
      const text = editor.rows()[1]
      expect(text).toBeGreaterThan(2500)
      editor.go(1, 0)
      const steps = editor.undoCount
      editor.press('f5', 'ctrl+up')
      expect(editor.undoCount).toBe(steps)
      expectRows(editor, [1800, text, 1800])
      // the other rows go down to theirs, the last step as far as that
      editor.go(0, 0)
      editor.press('f5', ...Array(4).fill('ctrl+up'))
      expect(editor.undoCount).toBe(steps + 2)
      const [first] = editor.rows()
      expect(first).toBeLessThan(1400)
      expectRows(editor, [first, text, 1800])
      expectSavedAlike(editor)
    }
  })

  it('takes the lines a merged cell lies over', () => {
    const editor = tableOf({
      merges: [
        [
          [0, 0],
          [1, 1],
        ],
      ],
    })
    const [, , outside] = widths(editor)[2]
    editor.go(0, 0)
    editor.press('f5', 'ctrl+right')
    expect(widths(editor)[2]).toEqual([outside + STEP, outside + STEP, outside])
  })
})

describe('Alt+arrow', () => {
  it('does nothing at the last row and column', () => {
    const editor = tableOf()
    const steps = editor.undoCount
    editor.go(2, 2)
    editor.press('f5', 'alt+right', 'alt+down')
    expect(editor.undoCount).toBe(steps)
  })

  it('stops where a cell on the side that gives way has no more room', () => {
    const editor = tableOf({ tall: 1500 })
    editor.go(0, 0)
    editor.press('f5', ...Array(5).fill('alt+up'))
    const [first, second, third] = editor.rows()
    expect(first).toBeLessThan(1400)
    expect(Math.abs(first + second - 3000)).toBeLessThan(40)
    expect(Math.abs(third - 1500)).toBeLessThan(40)
  })

  it('leaves the table as tall as its rows when wider cells make them lower', () => {
    // the line of a table treated as a character goes by the height the table stores. In an .hwpx
    // the rows were measured with a share each of what it stored beyond what they need
    const made = tableOf({ asChar: true, tall: 282 })
    made.write(1, 0, '좁은 칸에서는 여러 줄이 되는 글이다. '.repeat(6))
    made.write(2, 1, '여러', '줄인', '칸')
    const { parentParaIndex, controlIndex } = made.pos
    const saved = new HwpDocument(made.doc.exportHwpx())
    const editor = tableEditor(saved, {
      ppi: parentParaIndex as number,
      ci: controlIndex as number,
    })
    const tall = editor.rows()[1]
    editor.go(1, 0)
    editor.press('f5')
    for (let i = 0; i < 12; i += 1) {
      editor.press('alt+right')
      const rows = editor.rows()
      const { tableHeight } = editor.wasm.getTableProperties(0, parentParaIndex, controlIndex)
      expect(Math.abs(tableHeight - sum(rows)), `${tableHeight}, rows ${rows}`).toBeLessThan(40)
    }
    expect(editor.rows()[1]).toBeLessThan(tall - 2000)
  })

  it('gives every row the height its text asks for in narrower and wider cells', () => {
    // the rows of a table treated as a character were pressed to the height it stored, or measured
    // too low: they have to come out as those of one that is not
    const make = (asChar: boolean) => {
      const editor = tableOf({ asChar, tall: 1700 })
      editor.write(0, 0, '너비가 바뀌면 줄 수가 바뀌는 글이다.')
      editor.write(1, 0, '이 글은 처음부터 두 줄이고 칸이 좁아지면 세 줄이 되었다가 네 줄이 된다.')
      editor.write(2, 1, '옆 칸의 글은 칸이 넓어지면 줄 수가 줄고 좁아지면 는다.')
      editor.go(1, 0)
      editor.press('f5')
      return editor
    }
    const [inLine, floating] = [make(true), make(false)]
    const seen = new Set<string>()
    for (const key of ['alt+left', 'alt+right', 'ctrl+left', 'ctrl+right']) {
      for (let i = 0; i < 14; i += 1) {
        inLine.press(key)
        floating.press(key)
        expect(widths(inLine)).toEqual(widths(floating))
        expectRows(inLine, floating.rows())
        seen.add(floating.rows().map(Math.round).join())
      }
    }
    expect(seen.size).toBeGreaterThan(4)
    expectSavedAlike(inLine)
  })

  it('lays the document out no more often than it has to', () => {
    // each time takes a third of a second in a document of 200 pages: once with the new widths to
    // see what the rows ask, once to put the paragraph back, and once with widths and rows
    const editor = tableOf({ asChar: true })
    editor.write(0, 0, '한 줄')
    editor.go(0, 0)
    editor.press('f5', 'alt+right')
    const batches = vi.spyOn(editor.doc, 'endBatch')
    const restored = vi.spyOn(editor.doc, 'restoreDeleteFragment')
    editor.press('alt+right')
    expect(batches).toHaveBeenCalledTimes(2)
    expect(restored).toHaveBeenCalledTimes(1)
  })

  it('does not make the table taller where the upper row holds a table that has no room left', () => {
    // seen in a real document: what the inner table asks was told 1 mm too low, and every press
    // gave that to the row below
    const { doc, at } = documentWithTable(3, 1)
    const outer = tableEditor(doc, at)
    outer.wasm.createTableInCellByPath(
      0,
      at.ppi,
      [{ controlIndex: at.ci, cellIndex: 1, cellParaIndex: 0 }],
      0,
      { rowCount: 3, colCount: 2 },
    )
    outer.wasm.setTableProperties(0, at.ppi, at.ci, { treatAsChar: false })
    const tall = sum(outer.rows())
    outer.go(1, 0)
    outer.press('f5', ...Array(4).fill('alt+up'))
    expect(sum(outer.rows()) - tall).toBeLessThan(60)
    expectSavedAlike(outer)
  })
})

describe('Shift+arrow', () => {
  it('moves the edge of the chosen cells alone, and the block goes along', () => {
    const editor = tableOf()
    const wide = widths(editor)[0][0]
    // from B2 up to A1: the edge between A and B in the rows 1 and 2, as A1 is the moving end
    editor.select([1, 1], [0, 0])
    editor.press('shift+right')
    const split = [wide + STEP, wide - STEP, wide]
    expect(widths(editor)).toEqual([split, split, [wide, wide, wide]])
    // the grid has one column more now, which B2 moved with
    expect(editor.block).toMatchObject({ anchor: { row: 1, col: 2 }, focus: { row: 0, col: 0 } })
    editor.press('shift+right')
    expect(widths(editor)[1]).toEqual([wide + 2 * STEP, wide - 2 * STEP, wide])
    expectSavedAlike(editor)
    editor.undo()
    editor.undo()
    expect(widths(editor)).toEqual(Array(3).fill([wide, wide, wide]))
  })

  it('brings the lines together again when the other rows catch up', () => {
    const start = tableOf()
    const wide = widths(start)[0][0]
    start.go(0, 0)
    start.press('f5', 'shift+right')
    const editor = start.reopened()
    expect(editor.wasm.getTableDimensions(0, ...ids(editor)).colCount).toBe(4)
    editor.select([1, 0], [2, 0])
    editor.press('shift+right')
    expect(editor.wasm.getTableDimensions(0, ...ids(editor)).colCount).toBe(3)
    expect(widths(editor)).toEqual(Array(3).fill([wide + STEP, wide - STEP, wide]))
  })

  it('moves an edge down in a column, the rest of the row staying', () => {
    for (const asChar of [false, true]) {
      const editor = tableOf({ asChar })
      editor.go(0, 0)
      editor.press('f5', 'shift+down')
      const tall = (row: number, col: number) =>
        editor.cells().find((cell) => cell.row === row && cell.col === col)!.height
      expect(tall(0, 0) - tall(0, 1)).toBeCloseTo(STEP, -1)
      expect(Math.abs(sum(editor.rows()) - 9000)).toBeLessThan(60)
      expectSavedAlike(editor)
    }
  })

  it('leaves an edge alone that a merged cell beside it does not share, and the last one', () => {
    // C2:C3 merged; the edge of B2 alone would cut into it
    const editor = tableOf({
      merges: [
        [
          [1, 2],
          [2, 2],
        ],
      ],
    })
    const wide = widths(editor)[0][0]
    const steps = editor.undoCount
    editor.go(1, 1)
    editor.press('f5', 'shift+right')
    expect(editor.undoCount).toBe(steps)
    editor.select([1, 1], [2, 1])
    editor.press('shift+right')
    expect(widths(editor)).toEqual([
      [wide, wide, wide],
      [wide, wide + STEP, wide - STEP],
      [wide, wide + STEP],
    ])
    editor.go(0, 2)
    editor.press('f5', 'shift+right')
    expect(editor.undoCount).toBe(steps + 1)
  })
})

describe('Shift+arrow on a selected table', () => {
  it('sizes all its columns and rows', () => {
    const editor = tableOf()
    const wide = widths(editor)[0][0]
    editor.selectTable()
    editor.press('shift+right', 'shift+down')
    expect(widths(editor)[1]).toEqual(Array(3).fill(wide + STEP))
    expectRows(editor, Array(3).fill(3000 + STEP))
    expect(editor.undoCount).toBe(2)
  })
})

describe('H and W', () => {
  it('keeps a row that is next to nothing tall', () => {
    // no cell is in the middle row alone, and the cells beside it end 1 HWPUNIT apart
    const editor = tableOf({
      asChar: true,
      merges: [
        [
          [0, 0],
          [1, 0],
        ],
        [
          [1, 1],
          [2, 1],
        ],
        [
          [0, 2],
          [1, 2],
        ],
      ],
    })
    const { parentParaIndex, controlIndex } = editor.pos
    const places = [
      [0, 3001],
      [0, 3000],
      [0, 3001],
      [3000, 6000],
      [3001, 6000],
      [3001, 6000],
    ].map(([start, end], cellIdx) => ({ cellIdx, start, end }))
    editor.wasm.setTableCellExtents(0, parentParaIndex, controlIndex, true, places)
    editor.write(0, 1, '칸이 좁아지면 줄이 늘어나는 글이다. '.repeat(3))
    editor.go(0, 0)
    editor.press('f5', ...Array(8).fill('alt+right'))
    const before = editor.grid()
    editor.select([0, 1], [2, 2])
    editor.press('w')
    expect(editor.grid()).toBe(before)
    expect(editor.block).toMatchObject({ anchor: { row: 0, col: 1 }, focus: { row: 2, col: 2 } })
  })

  it('share the size of the whole table, or of the block, between the cells', () => {
    const editor = tableOf()
    const wide = widths(editor)[0][0]
    editor.go(0, 0)
    editor.press('f5', ...Array(3).fill('ctrl+right'), ...Array(3).fill('ctrl+down'))
    // the block's own: A1:B1 share what they have, the rows below keep theirs
    editor.select([0, 0], [0, 1])
    editor.press('w')
    const half = Math.round((2 * wide + 3 * STEP) / 2)
    const [top, second] = widths(editor)
    expect(Math.abs(top[0] - half)).toBeLessThanOrEqual(1)
    expect(top[0] + top[1]).toBe(2 * wide + 3 * STEP)
    expect(second).toEqual([wide + 3 * STEP, wide, wide])
    expectSavedAlike(editor)
    editor.select([0, 0], [2, 3])
    editor.press('w', 'h')
    for (const row of widths(editor)) {
      for (const width of row) expect(Math.abs(width - (wide + STEP))).toBeLessThanOrEqual(1)
    }
    expectRows(editor, Array(3).fill(3000 + STEP))
    expectSavedAlike(editor)
  })

  it('give every row the height of the tallest text, as Hangul does', () => {
    for (const asChar of [false, true]) {
      const editor = tableOf({ asChar, tall: 1300 })
      editor.write(0, 0, '글', '글', '글', '글')
      const text = editor.rows()[0]
      expect(text).toBeGreaterThan(5000)
      editor.select([0, 0], [2, 2])
      editor.press('h')
      expectRows(editor, [text, text, text])
      expectSavedAlike(editor)
    }
  })

  it('leave no undo step where the cells are equal already', () => {
    const editor = tableOf()
    const steps = editor.undoCount
    editor.select([0, 0], [2, 2])
    editor.press('h', 'w')
    expect(editor.undoCount).toBe(steps)
    expect(editor.said).toEqual([])
  })

  it('say why a block is left alone', () => {
    const cut = tableOf({
      merges: [
        [
          [1, 1],
          [2, 1],
        ],
      ],
    })
    cut.select([0, 0], [1, 2])
    cut.press('w')
    expect(cut.said.at(-1)).toContain('merged cell crosses')

    const left = tableOf()
    left.select([0, 0], [1, 1], ['0,1'])
    left.press('w')
    expect(left.said.at(-1)).toContain('leaves cells out')
    // the studio keeps the key of a cell Ctrl+clicked beside the block too
    left.select([0, 0], [0, 1], ['2,2'])
    left.go(0, 0)
    left.press('f5', 'ctrl+right')
    left.select([0, 0], [0, 1], ['2,2'])
    const steps = left.undoCount
    left.press('w')
    expect(left.undoCount).toBe(steps + 1)

    // A1:A2 beside two cells in row 1 and one in row 2: a third of the one, half of the other
    const uneven = tableOf()
    for (const [from, to] of [
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 1],
        [1, 2],
      ],
    ] as Merge[]) {
      uneven.select(from, to)
      uneven.run('table:cell-merge')
    }
    uneven.select([0, 0], [2, 2])
    const made = uneven.undoCount
    uneven.press('w')
    expect(uneven.said.at(-1)).toContain('different numbers of cells')
    expect(uneven.undoCount).toBe(made)
  })
})

describe('in a table inside a cell', () => {
  it('the keys size that table, and the outer one keeps its columns', () => {
    const doc = new HwpDocument(
      readFileSync(join(import.meta.dirname, 'fixtures', 'nested-depth2.hwp')),
    )
    const cell = { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }
    const outer = tableEditor(doc, { ppi: 1 })
    const inner = tableEditor(doc, { ppi: 1, above: [cell] })
    const [before, own] = [widths(outer), widths(inner)]
    inner.select([0, 0], [1, 0])
    inner.press('shift+right')
    expect(widths(inner)[0].slice(0, 2)).toEqual([own[0][0] + STEP, own[0][1] - STEP])
    inner.press('alt+left', 'ctrl+right')
    expect(sum(widths(inner)[0])).toBe(sum(own[0]) + STEP)
    expect(widths(outer)).toEqual(before)
    expectSavedAlike(inner)
  })
})

/** The table's paragraph and number, from the caret. */
const ids = ({ pos }: TableEditor) => [pos.parentParaIndex, pos.controlIndex] as [number, number]
