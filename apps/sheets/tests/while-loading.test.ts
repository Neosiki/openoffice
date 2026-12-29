/** Which commands wait for the rest of a workbook, or for the results of its formulas. */
import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import { describe, expect, it, vi } from 'vitest'

import {
  afterCalculating,
  commandNeedsRest,
  commandTakesResults,
  isLoadingRest,
  opsTakeResults,
  ribbonNeedsRest,
  installUndoWait,
  ribbonTakesResults,
  waitingEdits,
  whatWaits,
} from '../src/renderer/while-loading'
import { startFullLoad } from '../src/renderer/full-load'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import { openBook, usualSheet } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})
vi.mock('../src/renderer/full-load', () => ({ startFullLoad: vi.fn() }))

describe('while loading', () => {
  it.each([
    ['univer.command.copy', true],
    ['sheet.command.cut', true],
    ['sheet.command.sort-range', true],
    ['sheet.command.set-filter-criteria', true],
    ['sheet.operation.open-filter-panel', true],
    ['univer.command.paste', false],
    ['sheet.command.set-style', false],
  ])('commandTakesResults(%s) is %s', (id, takes) => {
    expect(commandTakesResults(id)).toBe(takes)
  })

  it.each([
    ['copy', true],
    ['paste-special', true],
    ['remove-duplicates', true],
    ['pivot', true],
    ['paste', false],
    ['bold', false],
    ['zoom-in', false],
  ])('ribbonTakesResults(%s) is %s', (command, takes) => {
    expect(ribbonTakesResults(command)).toBe(takes)
  })

  it.each([
    [['copy_range'], true],
    [['set_range_values', 'sort_range'], true],
    [['set_range_values'], false],
    [[], false],
  ])('opsTakeResults(%j) is %s', (ops, takes) => {
    expect(opsTakeResults(ops.map((op) => ({ op }) as unknown as WorkbookOperation))).toBe(takes)
  })

  // id, waits when the selection is loaded, waits when it is not
  it.each([
    ['sheet.command.sort-range', true, true],
    ['sheet.command.set-worksheet-name', true, true],
    ['sheet.command.insert-range-move-down', true, true],
    ['sheet.command.move-range', true, true],
    ['sheet.command.set-style', false, true],
    ['sheet.command.clear-selection-content', false, true],
    ['sheet.command.set-range-values', false, true],
    ['sheet.command.set-selections', false, false],
    ['sheet.operation.set-zoom-ratio', false, false],
  ])('commandNeedsRest(%s): loaded %s, else %s', (id, loaded, missing) => {
    expect(commandNeedsRest(id, () => true)).toBe(loaded)
    expect(commandNeedsRest(id, () => false)).toBe(missing)
  })

  it.each([
    ['zoom-in', false, false],
    ['copy', false, false],
    ['paste', false, false],
    ['freeze', false, false],
    ['bold', false, true],
    ['sort-asc', true, true],
    ['replace', true, true],
    ['cf-new', true, true],
  ])('ribbonNeedsRest(%s): loaded %s, else %s', (command, loaded, missing) => {
    expect(ribbonNeedsRest(command, () => true)).toBe(loaded)
    expect(ribbonNeedsRest(command, () => false)).toBe(missing)
  })

  it('is loading the rest only until the live formulas are ready', () => {
    const state = (live?: { ready: boolean }) => ({ live }) as unknown as LazyWorkbookState
    expect(isLoadingRest(null)).toBe(false)
    expect(isLoadingRest(state())).toBe(false)
    expect(isLoadingRest(state({ ready: false }))).toBe(true)
    expect(isLoadingRest(state({ ready: true }))).toBe(false)
  })
})

describe('what waits', () => {
  it('is done before a save goes on, all of it', async () => {
    const book = await openBook({ sheets: [usualSheet(200)] })
    try {
      const { runtime, lazyWorkbookRef } = book
      const order: string[] = []
      const context = { runtime, lazyWorkbookRef, setMessage: () => undefined }
      const ask = (what: string, next?: () => void) =>
        void afterCalculating(context, async () => {
          await new Promise((resolve) => setTimeout(resolve, 5))
          order.push(what)
          next?.()
        })
      ask('bold', () => ask('and what follows it'))
      ask('sort')
      await whatWaits()
      order.push('save')
      expect(order).toEqual(['bold', 'sort', 'and what follows it', 'save'])

      // One that waits for a calculation without an end does not hold it up for good.
      let done = (): void => undefined
      void afterCalculating(context, () => new Promise<void>((resolve) => (done = resolve)))
      await whatWaits(20)
      done()
      await whatWaits()
    } finally {
      book.dispose()
    }
  })
})

describe('an undo while the rest is loading', () => {
  it('waits when it moves rows, and takes a typed cell back at once', async () => {
    const book = await openBook({ sheets: [usualSheet(200)] })
    const { runtime, lazyWorkbookRef, state, live, sheet } = book
    const context = { runtime, lazyWorkbookRef, setMessage: () => undefined }
    const gate = installUndoWait(context, () => false)
    const told = vi.fn()
    waitingEdits.onChange = told
    try {
      runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().insertRows(5, 2)
      await book.settled()
      await book.type(3, 5, { v: 'typed', t: 1 })

      let loaded = (): void => undefined
      vi.mocked(startFullLoad).mockReturnValue(new Promise<void>((resolve) => (loaded = resolve)))
      Object.assign(live, { ready: false })
      state.flags.preloadComplete = false
      expect(isLoadingRest(state)).toBe(true)

      await book.undo()
      expect(book.value(3, 5)).toBeUndefined()
      expect(waitingEdits.any).toBe(false)
      await book.undo()
      expect(sheet().getRowCount()).toBe(202)
      // closing the workbook now asks first
      expect(waitingEdits.any).toBe(true)

      Object.assign(live, { ready: true })
      state.flags.preloadComplete = true
      loaded()
      await whatWaits()
      expect(sheet().getRowCount()).toBe(200)
      expect(waitingEdits.any).toBe(false)
      expect(told).toHaveBeenCalledTimes(2)
    } finally {
      waitingEdits.onChange = null
      gate.dispose()
      book.dispose()
    }
  })
})
