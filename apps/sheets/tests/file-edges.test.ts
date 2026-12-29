/**
 * Ctrl+Arrow and Ctrl+A in a workbook the grid holds only a part of: the edges
 * are those of the data in the file and in the journal, not of the rows loaded.
 */
import { Direction } from '@univerjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
import {
  fileDataRange,
  fileEdge,
  firstEmptyRow,
  leavesLoadedCells,
} from '../src/renderer/file-edges'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const ROWS = 100_000
const COLUMNS = 6

/** Column A: rows 0 to 49,999 and 70,000 to the end; row 0: columns A to C. */
const filled = (row: number, column: number): boolean =>
  column === 0 ? row < 50_000 || row >= 70_000 : row === 0 && column < 3

const read = vi.fn()

beforeEach(() => {
  read.mockReset().mockImplementation(async ({ range }) => {
    const cells: object[] = []
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      for (let column = range.startColumn; column <= range.endColumn; column += 1) {
        if (filled(row, column)) cells.push({ row, column, value: 1 })
      }
    }
    return {
      cells,
      rows: [],
      merges: [],
      hyperlinks: [],
      indexingComplete: true,
      indexedThroughRow: ROWS - 1,
    }
  })
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange: read } })
})
afterEach(() => vi.unstubAllGlobals())

function open(loaded = true): LazyWorkbookState {
  return {
    flags: { preloadComplete: false, preloadRunning: false },
    editJournal: createEditJournal(),
    loadedRanges: new Map(
      loaded ? [['s1', { startRow: 0, endRow: 199, startColumn: 0, endColumn: COLUMNS - 1 }]] : [],
    ),
    file: { sessionId: 'x', sheets: [{ id: 's1', rowCount: ROWS, columnCount: COLUMNS }] },
  } as unknown as LazyWorkbookState
}

const current = () => true
const at = (row: number, column = 0) => ({ row, column })
const down = (state: LazyWorkbookState, row: number, gridEnd = ROWS - 1) =>
  fileEdge(state, 's1', at(row), Direction.DOWN, gridEnd, current)

describe('the line Ctrl+Arrow goes to', () => {
  it('is the end of a run of data that goes on far past the loaded rows', async () => {
    expect(await down(open(), 0)).toBe(49_999)
  })

  it('is the next filled cell from the end of a run, and from a blank one', async () => {
    const state = open()
    expect(await down(state, 49_999)).toBe(70_000)
    expect(await down(state, 60_000)).toBe(70_000)
    expect(await down(state, 70_000)).toBe(ROWS - 1)
  })

  it('goes up and sideways alike', async () => {
    const state = open()
    expect(await fileEdge(state, 's1', at(ROWS - 1), Direction.UP, ROWS - 1, current)).toBe(70_000)
    expect(await fileEdge(state, 's1', at(70_000), Direction.UP, ROWS - 1, current)).toBe(49_999)
    expect(await fileEdge(state, 's1', at(0, 0), Direction.RIGHT, 25, current)).toBe(2)
    expect(await fileEdge(state, 's1', at(0, 2), Direction.RIGHT, 25, current)).toBe(25)
    expect(await fileEdge(state, 's1', at(0, 2), Direction.LEFT, 25, current)).toBe(0)
  })

  it('counts what was typed and what was cleared this session', async () => {
    const state = open()
    recordSetRangeValues(state.editJournal, 's1', {
      30_000: { 0: { v: null } },
      [ROWS + 500]: { 0: { v: 'typed below the file' } },
    })
    expect(await down(state, 0)).toBe(29_999)
    expect(await down(state, 70_000, ROWS + 999)).toBe(ROWS - 1)
    expect(await down(state, ROWS - 1, ROWS + 999)).toBe(ROWS + 500)
  })

  it('waits for the part of the file that is not indexed yet', async () => {
    vi.useFakeTimers()
    const whole = read.getMockImplementation()!
    read.mockImplementationOnce(async (request) => ({
      ...(await whole(request)),
      cells: [],
      indexingComplete: false,
      indexedThroughRow: 5,
    }))
    const edge = down(open(), 0)
    await vi.runAllTimersAsync()
    expect(await edge).toBe(49_999)
    vi.useRealTimers()
  })

  it('gives nothing once the workbook is closed, and passes a failure of the read on', async () => {
    let isOpen = true
    const whole = read.getMockImplementation()!
    read.mockImplementation(async (request) => {
      isOpen = false
      return whole(request)
    })
    expect(await fileEdge(open(), 's1', at(0), Direction.DOWN, ROWS - 1, () => isOpen)).toBeNull()
    read.mockRejectedValue(new Error('disk'))
    await expect(down(open(), 0)).rejects.toThrow('disk')
  })

  it('finds the first empty row under a column of data', async () => {
    expect(await firstEmptyRow(open(), 's1', at(10), current)).toBe(50_000)
    expect(await firstEmptyRow(open(), 's1', at(70_000), current)).toBe(ROWS)
  })
})

describe('whether the loaded cells are enough', () => {
  const leaves = (state: LazyWorkbookState, from: number, to: number) =>
    leavesLoadedCells(state, 's1', at(from), at(to), Direction.DOWN)

  it('is not so on the way past or up to the last loaded row', () => {
    const state = open()
    expect(leaves(state, 0, 100)).toBe(false)
    expect(leaves(state, 0, 199)).toBe(true)
    expect(leaves(state, 150, 60_000)).toBe(true)
    expect(leaves(open(false), 0, 1)).toBe(true)
    // every column of the file is loaded
    expect(leavesLoadedCells(state, 's1', at(0, 0), at(0, 5), Direction.RIGHT)).toBe(false)
  })

  it('is always so for a workbook that is all in the grid', () => {
    const state = open()
    state.flags.preloadComplete = true
    expect(leaves(state, 0, 60_000)).toBe(false)
    expect(fileDataRange(state, 's1')).toBeNull()
  })

  it('makes Ctrl+A the whole data of the file otherwise, with the rows added since', () => {
    const state = open()
    expect(fileDataRange(state, 's1')).toEqual({
      startRow: 0,
      endRow: ROWS - 1,
      startColumn: 0,
      endColumn: COLUMNS - 1,
    })
    state.editJournal.structuralOps.set('s1', [
      { kind: 'insert-rows', index: 1, count: 5 },
    ] as never)
    expect(fileDataRange(state, 's1')?.endRow).toBe(ROWS + 4)
    expect(fileDataRange(state, 'unknown')).toBeNull()
  })
})
