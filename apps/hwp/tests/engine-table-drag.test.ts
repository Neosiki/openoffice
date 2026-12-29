/**
 * A line of a table dragged with the mouse (studio-plugin/hancom-keys.mjs hancomDragLine and
 * hancomDragPosition), on the real engine and held against what Hancom Hangul 2024 left in its own
 * table after the same drags.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { hancomDragCell, hancomDragPosition } from '../studio-plugin/hancom-keys.mjs'
import HANGUL from './fixtures/hangul-table-drags.json'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

type Axis = 'col' | 'row'
type Place = [number, number]

/** "B3" as [row, column]. */
const place = (address: string): Place => [Number(address.slice(1)) - 1, address.charCodeAt(0) - 65]
const sum = (numbers: number[]) => numbers.reduce((all, one) => all + one, 0)

/** A table with columns and rows of the given sizes, HWPUNIT. */
function tableOf(widths: number[], heights: number[], asChar = false): TableEditor {
  const { doc, at } = documentWithTable(heights.length, widths.length)
  const editor = tableEditor(doc, at)
  editor.wasm.setTableProperties(0, at.ppi, at.ci, { treatAsChar: asChar })
  const changes = editor.cells().map(({ cellIdx, row, col, width, height }) => ({
    cellIdx,
    widthDelta: widths[col] - width,
    heightDelta: heights[row] - height,
  }))
  editor.wasm.resizeTableCells(0, at.ppi, at.ci, changes)
  return editor
}

/** How wide the cells of each row are (along 'col'), or how tall those of each column. */
function sizes(editor: TableEditor, axis: Axis): number[][] {
  const lists = new Map<number, { at: number; size: number }[]>()
  for (const { row, col, width, height } of editor.cells()) {
    const [list, at, size] = axis === 'col' ? [row, col, width] : [col, row, height]
    if (!lists.has(list)) lists.set(list, [])
    lists.get(list)!.push({ at, size })
  }
  return [...lists.keys()]
    .sort((a, b) => a - b)
    .map((key) =>
      lists
        .get(key)!
        .sort((a, b) => a.at - b.at)
        .map(({ size }) => size),
    )
}

describe.each([false, true])('a dragged line (a table as a character: %s)', (asChar) => {
  it('leaves the sizes Hangul leaves', () => {
    const editor = tableOf(HANGUL.widths, HANGUL.heights, asChar)
    const listNames = { col: [1, 2, 3, 4, 5], row: ['A', 'B', 'C', 'D'] }
    for (const [axis, cell, keys, block, by, changed, after] of HANGUL.cases as [
      Axis,
      string,
      string,
      string,
      number,
      'all' | (string | number)[],
      number[],
    ][]) {
      const what = `${axis} line of ${cell} by ${by}, ${keys || 'no key'}, block ${block || 'none'}`
      if (block) editor.select(...(block.split(':').map(place) as [Place, Place]))
      else editor.go(0, 0)
      expect(editor.drag(axis, place(cell), by, keys), what).toBe(true)
      const [before, now] = [axis === 'col' ? HANGUL.widths : HANGUL.heights, sizes(editor, axis)]
      listNames[axis].forEach((name, i) => {
        const wanted = changed === 'all' || changed.includes(name) ? after : before
        const isAlike =
          now[i].length === wanted.length &&
          now[i].every((size, k) => Math.abs(size - wanted[k]) <= 2)
        expect(isAlike, `${what}: ${name} is ${now[i]}, not ${wanted}`).toBe(true)
      })
      // the rows draw as tall as their cells store, in the file too
      if (axis === 'row' && changed === 'all') {
        editor.rows().forEach((height, row) => {
          expect(Math.abs(height - after[row]), `${what}: row ${row}`).toBeLessThan(60)
        })
      }
      editor.undo()
    }
    expect(editor.undoCount).toBe(0)
  })

  it('goes no further than the cells on both sides give way', () => {
    // two lines of text, in a row that is no taller than they are
    const low = tableOf([6000, 6000], [3000, 1300], asChar)
    low.write(1, 0, '글', '글')
    const text = low.rows()[1]
    const editor = tableOf([6000, 6000, 6000], [3000, 5000, 3000], asChar)
    editor.write(1, 0, '글', '글')
    // the row goes down to its text, and the one below gets what that gives
    editor.drag('row', [1, 0], -8000)
    const [, second, third] = editor.rows()
    expect(Math.abs(second - text)).toBeLessThan(60)
    expect(Math.abs(third - (8000 - text))).toBeLessThan(80)
    expect(Math.abs(sum(editor.rows()) - 11000)).toBeLessThan(80)
  })
})

describe('a drag that changes nothing', () => {
  it('leaves no undo step', () => {
    const editor = tableOf([6000, 6000], [3000, 3000])
    editor.drag('col', [0, 0], 0)
    // the edge of one cell alone at the end of its row: the table would come apart
    editor.drag('col', [0, 1], 1500, 'shift')
    editor.drag('row', [1, 0], 1500, 'shift')
    expect(editor.undoCount).toBe(0)
    expect(sizes(editor, 'col')).toEqual([
      [6000, 6000],
      [6000, 6000],
    ])
  })
})

describe('a line merged cells lie over', () => {
  it('moves for every row, the merged cell taking up what the ones beside it give', () => {
    const editor = tableOf([6000, 6000, 6000], [3000, 3000, 3000])
    editor.select([0, 0], [0, 1])
    editor.run('table:cell-merge')
    editor.drag('col', [1, 0], 1500)
    expect(sizes(editor, 'col')).toEqual([
      [12000, 6000],
      [7500, 4500, 6000],
      [7500, 4500, 6000],
    ])
    editor.drag('col', [1, 0], 1500, 'ctrl')
    expect(sizes(editor, 'col')).toEqual([
      [13500, 6000],
      [9000, 4500, 6000],
      [9000, 4500, 6000],
    ])
    const saved = editor.reopened()
    expect(sizes(saved, 'col')).toEqual(sizes(editor, 'col'))
  })
})

describe('in a table inside a cell', () => {
  it('sizes that table, and the outer one stays', () => {
    const doc = new HwpDocument(
      readFileSync(join(import.meta.dirname, 'fixtures', 'nested-depth2.hwp')),
    )
    const outer = tableEditor(doc, { ppi: 1 })
    const inner = tableEditor(doc, {
      ppi: 1,
      above: [{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }],
    })
    const [around, [own]] = [sizes(outer, 'col'), sizes(inner, 'col')]
    expect(inner.drag('col', [0, 0], 600)).toBe(true)
    expect(sizes(inner, 'col')[0].slice(0, 2)).toEqual([own[0] + 600, own[1] - 600])
    expect(sizes(outer, 'col')).toEqual(around)
  })
})

describe('while the line is dragged', () => {
  /** The studio's drag of the line after the cell over a place, with the pointer on that cell. */
  function dragOf(editor: TableEditor, axis: Axis, row: number, col: number) {
    const { parentParaIndex: ppi, controlIndex: ci } = editor.pos
    const bboxes = editor.wasm.getTableCellBboxes(0, ppi, ci) as Record<string, number>[]
    const grabbed = bboxes.find((box) => box.row === row && box.col === col)!
    const end = (box: Record<string, number>) => (axis === 'col' ? box.x + box.w : box.y + box.h)
    const line = end(grabbed)
    const edge = { type: axis, pageIndex: 0 }
    const affectedCellIndices = bboxes
      .filter((box) => Math.abs(end(box) - line) < 1)
      .map((box) => box.cellIdx)
    const [x, y] = [grabbed.x + grabbed.w / 2, grabbed.y + grabbed.h / 2]
    const ih = { ...editor.ih, cachedCellBboxes: bboxes }
    const drag = {
      edge,
      bboxes,
      affectedCellIndices,
      tableRef: { sec: 0, ppi, ci },
      borderOriginalPos: line,
      minResizePos: line - 1000,
      maxResizePos: line + 1000,
      ieumCell: hancomDragCell(ih, edge, affectedCellIndices, x, y),
    }
    /** How far the line goes when the pointer is far to one side of it, px. */
    const reach = (way: number, e = {}) => hancomDragPosition(ih, drag, line + way, e) - line
    return { grabbed, drag, reach }
  }

  it('knows the cell the pointer is beside', () => {
    const editor = tableOf([6000, 6000, 6000], [3000, 3000, 3000])
    for (const [row, col] of [
      [0, 0],
      [2, 1],
    ]) {
      const { grabbed, drag } = dragOf(editor, 'col', row, col)
      expect(drag.ieumCell).toBe(grabbed.cellIdx)
    }
    expect(dragOf(editor, 'row', 1, 2).drag.ieumCell).toBe(5)
  })

  it('stops where a cell has no width left but its margins and 1 mm', () => {
    const editor = tableOf([6000, 6000, 6000], [3000, 3000, 3000])
    const { reach } = dragOf(editor, 'col', 1, 0)
    // 80 px wide each; the margins are 1.8 mm on both sides
    const furthest = reach(500)
    expect(furthest).toBeGreaterThan(50)
    expect(furthest).toBeLessThan(66)
    expect(reach(-500)).toBeCloseTo(-furthest, 0)
    expect(reach(20)).toBe(20)
    // with Ctrl nothing beyond the line has to give way
    expect(reach(500, { ctrlKey: true })).toBeCloseTo(500, 6)
    expect(reach(-500, { ctrlKey: true })).toBeCloseTo(-furthest, 0)
  })

  it('asks only the cells that move', () => {
    const editor = tableOf([6000, 6000, 6000], [3000, 3000, 3000])
    // A1 | B1 narrower on the right: the line between them went right in the first row
    editor.go(0, 0)
    editor.drag('col', [0, 0], 3000, 'shift')
    const { reach } = dragOf(editor, 'col', 1, 0)
    const alone = reach(500, { shiftKey: true })
    expect(alone).toBeGreaterThan(50)
    // a block of the second and third row, grabbed at the second
    editor.select([1, 0], [2, 0])
    expect(dragOf(editor, 'col', 1, 0).reach(500)).toBeCloseTo(alone, 0)
    expect(dragOf(editor, 'col', 1, 0).reach(500, { shiftKey: true })).toBeCloseTo(alone, 0)
  })
})
