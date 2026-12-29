import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RANGE_TYPE } from '@univerjs/core'
import { IStatusBarService, StatusBarController } from '@univerjs/sheets-ui'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { BehaviorSubject } from 'rxjs'

import { installStatusBarFileStats, visibleRowBands } from '../src/renderer/statusbar-file-stats'

const bounds = { startRow: 0, endRow: 9, startColumn: 0, endColumn: 0 }

describe('visibleRowBands', () => {
  it('keeps a fully visible selection as one band', () => {
    expect(visibleRowBands(bounds, () => true)).toEqual([bounds])
  })

  it('splits around hidden and filtered-out rows like the Univer status bar', () => {
    const hidden = new Set([0, 3, 4, 9])
    expect(visibleRowBands(bounds, (row) => !hidden.has(row))).toEqual([
      { ...bounds, startRow: 1, endRow: 2 },
      { ...bounds, startRow: 5, endRow: 8 },
    ])
  })

  it('returns no bands when every row is hidden and null past the band cap', () => {
    expect(visibleRowBands(bounds, () => false)).toEqual([])
    expect(visibleRowBands(bounds, (row) => row % 2 === 0, 3)).toBeNull()
  })
})

type State = { values: Array<{ func: string; value: number }>; pattern: string | null } | null

function harness(
  opts: {
    hiddenRows?: Set<number>
    selections?: unknown[]
    rowCount?: number
    fileRows?: number
    ops?: { kind: string; index: number; count: number }[]
  } = {},
) {
  const state$ = new BehaviorSubject<State>(null)
  const statusBar = { state$, setState: (next: State) => state$.next(next) }
  const selections = opts.selections ?? [
    { range: { startRow: 0, endRow: 9, startColumn: 0, endColumn: 0, rangeType: 0 } },
  ]
  const selectionsService = { getCurrentSelections: () => selections }
  const calculateSelection = vi.fn()
  const controller = { _calculateSelection: calculateSelection }
  const sheet = { getRowVisible: (row: number) => !(opts.hiddenRows ?? new Set()).has(row) }
  const worksheet = {
    getSheetId: () => 's1',
    getMaxRows: () => opts.rowCount ?? 10,
    getMaxColumns: () => 1,
    getSheet: () => sheet,
  }
  const runtime = {
    univerAPI: { getActiveWorkbook: () => ({ getActiveSheet: () => worksheet }) },
    univer: {
      __getInjector: () => ({
        get: (token: unknown) => {
          if (token === IStatusBarService) return statusBar
          if (token === StatusBarController) return controller
          if (token === SheetsSelectionsService) return selectionsService
          throw new Error('unexpected token')
        },
      }),
    },
  }
  const state = {
    formulaMode: false,
    flags: { preloadComplete: false },
    loadedRanges: new Map([['s1', bounds]]),
    file: { sheets: [{ id: 's1', rowCount: opts.fileRows ?? 10, columnCount: 1 }] },
    editJournal: { structuralOps: new Map(opts.ops ? [['s1', opts.ops]] : []) },
  }
  const aggregate = vi.fn(async (_sheetId: string, b: typeof bounds) => ({
    ok: true as const,
    aggregate: {
      nonEmpty: b.endRow - b.startRow + 1,
      numericCount: b.endRow - b.startRow + 1,
      sum: b.endRow - b.startRow + 1,
      min: 1,
      max: 1,
    },
  }))
  const installed = installStatusBarFileStats({
    runtime: runtime as never,
    lazyWorkbookRef: { current: state as never },
    aggregate: aggregate as never,
  })
  // The footer is told after the module, as in the app.
  const shown: State[] = []
  state$.subscribe((next) => shown.push(next))
  shown.length = 0
  return {
    publish: (next: State) => statusBar.setState(next),
    shown,
    aggregate,
    installed,
    calculateSelection,
    controller,
  }
}

const upstream = { values: [{ func: 'COUNTA', value: 3 }], pattern: null }

describe('installStatusBarFileStats', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('gives Univer only the resident part of a million-row column selection', () => {
    const h = harness({ rowCount: 1_000_001 })
    h.controller._calculateSelection([{ ...bounds, rangeType: RANGE_TYPE.COLUMN }], null)
    expect(h.calculateSelection).toHaveBeenCalledWith([bounds], null)
  })

  it('aggregates only the visible row bands of a filtered selection', async () => {
    const h = harness({ hiddenRows: new Set([2, 3, 7]) })
    h.publish(upstream)
    await vi.advanceTimersByTimeAsync(200)
    expect(h.aggregate.mock.calls.map((c) => [c[1].startRow, c[1].endRow])).toEqual([
      [0, 1],
      [4, 6],
      [8, 9],
    ])
    const { values } = h.shown.at(-1)!
    expect(values.find((v) => v.func === 'COUNTA')?.value).toBe(7)
  })

  it('shows no number of the loaded cells for a selection that goes past them', async () => {
    const column = { range: { ...bounds, endRow: NaN, rangeType: RANGE_TYPE.COLUMN } }
    const h = harness({ rowCount: 2_000_000, fileRows: 2_000_000, selections: [column] })
    h.publish({ values: [{ func: 'SUM', value: 10 }], pattern: '0.0' })
    expect(h.shown).toEqual([{ values: [], pattern: '0.0' }])
    await vi.advanceTimersByTimeAsync(200)
    const { values } = h.shown.at(-1)!
    expect(values.find((v) => v.func === 'SUM')?.value).toBe(2_000_000)
  })

  it('counts on after a row was put in, and with too many bands to read one by one', async () => {
    const h = harness({
      rowCount: 201,
      fileRows: 200,
      ops: [{ kind: 'insert-rows', index: 3, count: 1 }],
      hiddenRows: new Set(Array.from({ length: 100 }, (_, index) => index * 2)),
      selections: [{ range: { ...bounds, endRow: 200, rangeType: 0 } }],
    })
    h.publish(upstream)
    await vi.advanceTimersByTimeAsync(200)
    expect(h.aggregate).toHaveBeenCalledTimes(1)
    const [, whole, options] = h.aggregate.mock.calls[0] as unknown as [
      string,
      typeof bounds,
      { isRowHidden(row: number): boolean },
    ]
    expect(whole).toEqual({ ...bounds, endRow: 200 })
    expect([2, 3].map(options.isRowHidden)).toEqual([true, false])
  })

  it('leaves the upstream numbers when every selected row is hidden', async () => {
    const h = harness({ hiddenRows: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) })
    h.publish(upstream)
    await vi.advanceTimersByTimeAsync(200)
    expect(h.aggregate).not.toHaveBeenCalled()
    expect(h.shown).toEqual([upstream])
  })

  it('cancels a pending recompute when Univer clears the status bar', async () => {
    const h = harness()
    h.publish(upstream)
    await vi.advanceTimersByTimeAsync(50)
    h.publish(null)
    await vi.advanceTimersByTimeAsync(300)
    expect(h.aggregate).not.toHaveBeenCalled()
    expect(h.shown).toEqual([upstream, null])
  })

  it('recomputes on an empty values list so cold streamed regions still get footer stats', async () => {
    const h = harness()
    h.publish({ values: [], pattern: null })
    await vi.advanceTimersByTimeAsync(200)
    expect(h.aggregate).toHaveBeenCalled()
    const { values } = h.shown.at(-1)!
    expect(values.find((v) => v.func === 'COUNTA')?.value).toBe(10)
  })

  it('skips the file read for a single-cell selection', async () => {
    const h = harness({
      selections: [
        { range: { startRow: 2, endRow: 2, startColumn: 0, endColumn: 0, rangeType: 0 } },
      ],
    })
    h.publish({ values: [], pattern: null })
    await vi.advanceTimersByTimeAsync(300)
    expect(h.aggregate).not.toHaveBeenCalled()
    expect(h.shown).toEqual([{ values: [], pattern: null }])
  })

  it('drops an in-flight result superseded by a cleared status bar', async () => {
    const h = harness()
    let release: () => void = () => {}
    h.aggregate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              ok: true as const,
              aggregate: { nonEmpty: 10, numericCount: 10, sum: 10, min: 1, max: 1 },
            })
        }),
    )
    h.publish(upstream)
    await vi.advanceTimersByTimeAsync(200)
    expect(h.aggregate).toHaveBeenCalledTimes(1)
    h.publish(null)
    release()
    await vi.advanceTimersByTimeAsync(10)
    expect(h.shown).toEqual([upstream, null])
  })
})
