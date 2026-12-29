/**
 * Deleting rows or columns and splitting cells with a cell block (issue #1036). The delete
 * commands read the caret alone, so of five selected rows one went; the split of several rows
 * left every column but the rightmost one half done. The commands run here as the app registers
 * them, on the real engine.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init from '@rhwp/core'
import { hancomCellBlockKey, tableCommands } from '../studio-plugin/hancom-keys.mjs'
import { cellBlockLines } from '../studio-plugin/table-commands.mjs'
import { type Step, documentWithTable, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** An editor on a table whose cells say where they started: "r0c0", "r0c1" and so on. */
function tableOf(rows: number, cols: number) {
  const { doc, at } = documentWithTable(rows, cols)
  return tableEditor(doc, at).fill()
}

/** A 6×2 table in the third cell of a 4×2 one. */
function tableInCell() {
  const { doc, at } = documentWithTable(4, 2)
  const outer = tableEditor(doc, at)
  const inCell: Step[] = [{ controlIndex: at.ci, cellIndex: 2, cellParaIndex: 0 }]
  const made = outer.wasm.createTableInCellByPath(0, at.ppi, inCell, 0, {
    rowCount: 6,
    colCount: 2,
  })
  expect(made.ok).toBe(true)
  const path = made.cellPath as Step[]
  const inner = tableEditor(doc, {
    ppi: at.ppi,
    above: path.slice(0, -1),
    ci: path[path.length - 1].controlIndex,
  })
  return { outer, inner }
}

describe('deleting the rows or columns of a cell block', () => {
  it('takes every selected row, dragged down or up, in one undo step', () => {
    for (const [anchor, focus] of [
      [
        [1, 0],
        [5, 2],
      ],
      [
        [5, 2],
        [1, 0],
      ],
      // one column of the rows is enough, as for the menu command at the caret
      [
        [1, 1],
        [5, 1],
      ],
    ] as [number, number][][]) {
      const ed = tableOf(8, 3)
      const before = ed.texts()
      ed.select(anchor, focus)
      const block = ed.block
      expect(ed.run('table:delete-row')).toBe(true)
      expect(ed.texts().map((row) => row[0])).toEqual(['r0c0', 'r6c0', 'r7c0'])
      expect(ed.undoCount).toBe(1)
      expect(ed.block).toBeNull()
      ed.undo()
      expect(ed.texts()).toEqual(before)
      expect(ed.block).toEqual(block)
    }
  })

  it('puts the caret in the row that came up, or in the last one', () => {
    for (const [last, row] of [
      [4, 3],
      [7, 2],
    ]) {
      const ed = tableOf(8, 3)
      ed.select([3, 1], [last, 1])
      ed.run('table:delete-row')
      const { cellIndex, cellPath } = ed.pos as { cellIndex: number; cellPath: Step[] }
      expect(ed.cells()[cellIndex]).toMatchObject({ row, col: 0 })
      expect(cellPath[0].cellIndex).toBe(cellIndex)
    }
  })

  it('takes every selected column', () => {
    const ed = tableOf(3, 6)
    ed.select([0, 1], [2, 4])
    expect(ed.run('table:delete-col')).toBe(true)
    expect(ed.texts()[0]).toEqual(['r0c0', 'r0c5'])
    expect(ed.undoCount).toBe(1)
  })

  it('keeps the table when every row is selected, and says how to delete it', () => {
    const ed = tableOf(3, 2)
    const before = ed.texts()
    ed.select([0, 0], [2, 1])
    expect(ed.run('table:delete-row')).toBe(false)
    expect(ed.texts()).toEqual(before)
    expect(ed.block).not.toBeNull()
    expect(ed.said).toHaveLength(1)
    expect(ed.said[0]).toContain('Delete Table')
  })

  it('takes the caret’s row without a cell block, every one its merged cell lies over', () => {
    const ed = tableOf(5, 2)
    ed.select([1, 0], [2, 0])
    ed.run('table:cell-merge')
    ed.go(2, 0)
    expect(ed.run('table:delete-row')).toBe(true)
    expect(ed.texts().map((row) => row[1])).toEqual(['r0c1', 'r3c1', 'r4c1'])
  })

  it('shortens a merged cell that runs past the block', () => {
    const ed = tableOf(6, 3)
    ed.select([0, 0], [3, 0])
    ed.run('table:cell-merge')
    ed.select([2, 1], [4, 2])
    expect(ed.run('table:delete-row')).toBe(true)
    const grid = ed.texts()
    expect(grid.map((row) => row[1])).toEqual(['r0c1', 'r1c1', 'r5c1'])
    // rows 2 and 3 went from under the merged cell
    expect(grid[1][0]).toBe(grid[0][0])
    expect(grid[2][0]).toBe('r5c0')
  })

  it('reaches a table inside a cell, and the outer table stays', () => {
    const { outer, inner } = tableInCell()
    const before = outer.grid()
    inner.select([1, 0], [3, 1])
    expect(inner.run('table:delete-row')).toBe(true)
    expect(inner.rows()).toHaveLength(3)
    expect(outer.grid()).toBe(before)
    // named by the outer table's numbers, without the services that reach it, it is left alone
    expect(tableCommands.deleteLines(inner.services, 'row')).toBe(false)
  })

  it('splits a block in a table inside a cell too', () => {
    const { outer, inner } = tableInCell()
    const before = outer.grid()
    inner.select([0, 0], [4, 1])
    expect(tableCommands.splitSelected(inner.scoped(), { rows: 2, cols: 1 })).toBe(true)
    expect(inner.cells()).toHaveLength(22)
    expect(inner.rows()).toHaveLength(11)
    expect(outer.grid()).toBe(before)
  })
})

describe('the lines a cell block takes', () => {
  const box = (row: number, col: number, rowSpan = 1, colSpan = 1) => ({
    row,
    col,
    rowSpan,
    colSpan,
  })
  const range = (startRow: number, startCol: number, endRow: number, endCol: number) => ({
    startRow,
    startCol,
    endRow,
    endCol,
  })

  it('go on over a merged cell at its end, but not over a line with a cell outside the block', () => {
    // column 0: rows 0, 1, and 2-3 merged; column 1: four plain rows
    const boxes = [box(0, 0), box(1, 0), box(2, 0, 2), box(0, 1), box(1, 1), box(2, 1), box(3, 1)]
    expect(cellBlockLines(boxes, range(1, 0, 2, 0), 'row')).toEqual([1, 2, 3])
    expect(cellBlockLines(boxes, range(1, 0, 2, 1), 'row')).toEqual([1, 2])
    // a merged cell alone takes every row it lies over, as in Hangul
    expect(cellBlockLines(boxes, range(2, 0, 2, 0), 'row')).toEqual([2, 3])
  })

  it('leave out a line whose cells were all taken out with Ctrl+click', () => {
    const boxes = [0, 1, 2].flatMap((row) => [box(row, 0), box(row, 1)])
    const whole = range(0, 0, 2, 1)
    expect(cellBlockLines(boxes, whole, 'row', new Set(['1,0', '1,1']))).toEqual([0, 2])
    expect(cellBlockLines(boxes, whole, 'row', new Set(['1,0']))).toEqual([0, 1, 2])
  })
})

describe('splitting the cells of a block', () => {
  it('splits every column of several rows, not the rightmost alone', () => {
    for (const [rows, cols] of [
      [2, 1],
      [1, 2],
      [2, 2],
      [3, 2],
    ]) {
      const ed = tableOf(6, 3)
      ed.select([0, 0], [4, 2])
      expect(tableCommands.splitSelected(ed.services, { rows, cols })).toBe(true)
      // 15 cells into rows × cols each, and the three below as they were
      const grid = ed.texts()
      expect(ed.cells(), `${rows}×${cols}`).toHaveLength(15 * rows * cols + 3)
      expect([grid.length, grid[0].length]).toEqual([5 * rows + 1, 3 * cols])
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) expect(grid[r * rows][c * cols]).toBe(`r${r}c${c}`)
      }
      expect(grid[5 * rows]).toEqual([0, 1, 2].flatMap((c) => Array(cols).fill(`r5c${c}`)))
      // the block lies over what its cells became
      expect(ed.block).toMatchObject({
        anchor: { row: 0, col: 0 },
        focus: { row: 5 * rows - 1, col: 3 * cols - 1 },
      })
    }
  })

  it('leaves the cells around the block whole', () => {
    const ed = tableOf(5, 4)
    ed.select([1, 1], [3, 2])
    tableCommands.splitSelected(ed.services, { rows: 2, cols: 2 })
    expect(ed.cells()).toHaveLength(20 - 6 + 6 * 4)
    expect(ed.texts().map((row) => row[0])).toEqual([
      'r0c0',
      ...['r1c0', 'r1c0', 'r2c0', 'r2c0', 'r3c0', 'r3c0'],
      'r4c0',
    ])
  })

  it('stays split in the saved file', () => {
    const ed = tableOf(6, 3)
    ed.select([0, 0], [4, 2])
    tableCommands.splitSelected(ed.services, { rows: 2, cols: 1 })
    expect(ed.reopened().texts()).toEqual(ed.texts())
  })
})

describe('the keys in a cell block', () => {
  const press = (key: string, mods: Record<string, boolean>, command: string | null) => {
    const dispatch = vi.fn(() => true)
    const exit = vi.fn()
    const ih = {
      cursor: {
        isInCellSelectionMode: () => true,
        isProtectedCellSelectionMode: () => false,
        exitCellSelectionMode: exit,
      },
      dispatcher: { isEnabled: () => true, dispatch },
    }
    const e = { key, code: key, preventDefault: vi.fn(), ...mods }
    const taken = hancomCellBlockKey(ih, e, () => command)
    expect(exit).not.toHaveBeenCalled()
    return { taken, dispatched: dispatch.mock.calls.map((call: unknown[]) => call[0]) }
  }

  it('Ctrl+Backspace deletes the rows, and Alt+Delete asks with the block kept', () => {
    expect(press('Backspace', { ctrlKey: true }, null)).toEqual({
      taken: true,
      dispatched: ['table:delete-row'],
    })
    expect(press('Delete', { altKey: true }, 'table:delete-row-col')).toEqual({
      taken: true,
      dispatched: ['table:delete-row-col'],
    })
    // Backspace alone still empties the cells, which the studio does
    expect(press('Backspace', {}, null)).toEqual({ taken: false, dispatched: [] })
  })
})
