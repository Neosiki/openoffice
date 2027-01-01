/** Asking a page of Word whether it has changes nobody saved */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloseChecks, COMING_UP_MS, SILENT_MS, type DocsCloseState } from '../src/main/close-check'

const CLEAN: DocsCloseState = { dirty: false, autoSave: false, filePath: 'a.docx' }
const NO_ANSWER: DocsCloseState = { dirty: true, autoSave: false, unresponsive: true }

let checks: CloseChecks
let asked: number
let state: DocsCloseState | null
const page = { id: 7, isDestroyed: () => false, send: () => void asked++ }
const ask = () => {
  state = null
  void checks.ask(page).then((got) => {
    state = got
  })
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  checks = new CloseChecks()
  asked = 0
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a page that is asked for its changes', () => {
  it('answers, and everybody who asked meanwhile gets that', async () => {
    checks.isUp(page)
    const both = Promise.all([checks.ask(page), checks.ask(page)])
    expect(asked).toBe(1)
    checks.answered(7, CLEAN)
    expect(await both).toEqual([CLEAN, CLEAN])
  })

  it('counts as changed when it is up and says nothing', async () => {
    checks.isUp(page)
    ask()
    await pass(SILENT_MS - 1)
    expect(state).toBe(null)
    await pass(1)
    expect(state).toEqual(NO_ANSWER)
  })

  it('is asked again once it is up, and does not count as changed until then', async () => {
    ask()
    await pass(SILENT_MS + 500)
    expect(state).toBe(null)
    checks.isUp(page)
    expect(asked).toBe(2)
    checks.answered(7, CLEAN)
    await pass(0)
    expect(state).toEqual(CLEAN)
  })

  it('counts as changed when it never comes up', async () => {
    ask()
    await pass(COMING_UP_MS)
    expect(state).toEqual(NO_ANSWER)
    // the next one who asks waits as long
    ask()
    expect(asked).toBe(2)
  })

  it('has nothing any more when it is gone', async () => {
    ask()
    checks.gone(7)
    await pass(0)
    expect(state).toEqual({ dirty: false, autoSave: false })
    expect(await checks.ask({ ...page, isDestroyed: () => true })).toEqual({
      dirty: false,
      autoSave: false,
    })
  })
})
