/** Waiting for the calculation an edit set off. */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { calculated, isCalculating } from '../src/renderer/await-recalc'
import { setManualCalculation } from '../src/renderer/calc-options'
import type { LiveFormulas } from '../src/renderer/live-formulas'
import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

const open = async () =>
  (book = await openBook({
    sheets: [{ id: 's1', name: 'S', rows: 10, cell: () => undefined }],
  }))

describe('await recalc', { timeout: 60_000 }, () => {
  it('has nothing to wait for without live formulas, before they are ready, or in manual mode', async () => {
    await open()
    const busy = { ready: true, idle: false } as LiveFormulas
    expect(isCalculating(book.runtime, undefined)).toBe(false)
    expect(isCalculating(book.runtime, { ready: false, idle: false } as LiveFormulas)).toBe(false)
    expect(isCalculating(book.runtime, busy)).toBe(true)
    setManualCalculation(book.runtime, true)
    expect(isCalculating(book.runtime, busy)).toBe(false)
  })

  it('gives up when patience runs out or the signal aborts, and succeeds when idle', async () => {
    await open()
    const live = { ready: true, idle: false }
    const busy = live as unknown as LiveFormulas
    expect(await calculated(book.runtime, busy, 20)).toBe(false)
    const controller = new AbortController()
    const waiting = calculated(book.runtime, busy, Infinity, controller.signal)
    setTimeout(() => controller.abort(), 10)
    expect(await waiting).toBe(false)
    const done = calculated(book.runtime, busy, 5_000)
    setTimeout(() => (live.idle = true), 10)
    expect(await done).toBe(true)
  })

  it('returns once the results of an edit are in the cells', async () => {
    await open()
    const run = { column: 1, row: 0, count: 1, text: '=A1+1' }
    book.sheet().getCellMatrix().setValue(0, 0, { v: 41, t: 2 })
    book.live.rangeWritten('s1', [span(0, 0, 1)], [run])
    expect(await calculated(book.runtime, book.live, 10_000)).toBe(true)
    expect(book.value(0, 1)).toBe(42)
  })
})
