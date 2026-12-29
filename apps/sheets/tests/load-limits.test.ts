/**
 * How much of a large workbook is brought into the grid goes by the memory of
 * the computer, and what has to wait for all of it must know whether it comes.
 */
import { MAX_RANGE_OP_CELLS } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { loadWorkbookByBlocks } from '../src/renderer/block-load'
import { isLoadedWhole } from '../src/renderer/full-load'
import {
  loadedCellLimit,
  loadsWhole,
  rangeOpLimit,
  workbookCellCounts,
} from '../src/renderer/load-budget'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import { preloadEntireWorkbook } from '../src/renderer/univer-sync'

vi.mock('../src/renderer/univer-sync', () => ({ preloadEntireWorkbook: vi.fn() }))
vi.mock('../src/renderer/block-load', () => ({
  loadsByBlocks: (state: { formulaMode: boolean }) => !state.formulaMode,
  loadWorkbookByBlocks: vi.fn(),
}))

const GIB = 1024 ** 3

afterEach(() => vi.unstubAllGlobals())

describe('how many cells a computer keeps', () => {
  const counts = (storedCellCount: number) =>
    workbookCellCounts([{ rowCount: storedCellCount, columnCount: 1, storedCellCount }])

  it('grows with its memory', () => {
    expect(loadedCellLimit(8 * GIB)).toBe(11_930_464)
    expect(loadedCellLimit(16 * GIB)).toBe(23_860_929)
    // a host that does not tell is taken for a small one
    expect(loadedCellLimit(undefined)).toBe(loadedCellLimit(4 * GIB))
  })

  it('decides whether a large workbook is loaded whole', () => {
    const limit = loadedCellLimit(8 * GIB)
    expect(loadsWhole(counts(limit), 8 * GIB)).toBe(true)
    expect(loadsWhole(counts(limit + 1), 8 * GIB)).toBe(false)
    expect(loadsWhole(counts(limit + 1), 16 * GIB)).toBe(true)
  })

  it('bounds a change of a range only once the whole workbook is in the grid', () => {
    vi.stubGlobal('window', { desktopApi: { systemMemoryBytes: 8 * GIB } })
    expect(rangeOpLimit({ live: undefined })).toBe(MAX_RANGE_OP_CELLS)
    expect(rangeOpLimit({ live: { ready: false } as never })).toBe(MAX_RANGE_OP_CELLS)
    expect(rangeOpLimit({ live: { ready: true } as never })).toBe(loadedCellLimit(8 * GIB))
    // never less than what a streamed workbook allows
    vi.stubGlobal('window', { desktopApi: { systemMemoryBytes: 1024 } })
    expect(rangeOpLimit({ live: { ready: true } as never })).toBe(MAX_RANGE_OP_CELLS)
  })
})

describe('waiting for the whole workbook', () => {
  const runtime = {} as UniverRuntime
  const workbook = (more: object = {}, flags: object = {}): LazyWorkbookState =>
    ({
      formulaMode: false,
      flags: { preloadComplete: false, preloadRunning: false, ...flags },
      ...more,
    }) as unknown as LazyWorkbookState

  async function ask(state: LazyWorkbookState | null) {
    const onWait = vi.fn()
    const whole = await isLoadedWhole(runtime, { current: state }, () => undefined, onWait)
    return { whole, waited: onWait.mock.calls.length }
  }

  const completes = async (_runtime: unknown, ref: { current: LazyWorkbookState | null }) => {
    ref.current!.flags.preloadComplete = true
  }

  beforeEach(() => {
    vi.mocked(loadWorkbookByBlocks).mockReset().mockImplementation(completes)
    vi.mocked(preloadEntireWorkbook).mockReset().mockImplementation(completes)
  })

  it('does not wait when there is nothing to wait for', async () => {
    expect(await ask(null)).toEqual({ whole: true, waited: 0 })
    expect(await ask(workbook({}, { preloadComplete: true }))).toEqual({ whole: true, waited: 0 })
  })

  it('says no at once for a workbook that stays out of the grid', async () => {
    expect(await ask(workbook())).toEqual({ whole: false, waited: 0 })
    expect(loadWorkbookByBlocks).not.toHaveBeenCalled()
  })

  it('waits for one that is on its way, by blocks or by ranges', async () => {
    expect(await ask(workbook({ live: {} }))).toEqual({ whole: true, waited: 1 })
    expect(loadWorkbookByBlocks).toHaveBeenCalledOnce()
    expect(await ask(workbook({ formulaMode: true }))).toEqual({ whole: true, waited: 1 })
    expect(preloadEntireWorkbook).toHaveBeenCalledOnce()
  })

  it('says no when the load ends without the whole workbook', async () => {
    vi.mocked(loadWorkbookByBlocks).mockImplementation(async () => undefined)
    expect(await ask(workbook({ live: {} }))).toEqual({ whole: false, waited: 1 })
  })
})
