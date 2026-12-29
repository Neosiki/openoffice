import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Film } from '../src/renderer/video-export/film'

/** A player that opens at once and brings a frame after `seekMs`; never, when that is null. */
function fakePlayer(seekMs: number | null) {
  const el = new EventTarget() as EventTarget & Record<string, unknown>
  const seeks: number[] = []
  let at = 0
  Object.assign(el, { duration: 10, readyState: 4, load: () => {}, removeAttribute: () => {} })
  Object.defineProperty(el, 'src', {
    set: () => setTimeout(() => el.dispatchEvent(new Event('loadeddata')), 1),
  })
  Object.defineProperty(el, 'currentTime', {
    get: () => at,
    set: (to: number) => {
      seeks.push(to)
      at = to
      if (seekMs != null) setTimeout(() => el.dispatchEvent(new Event('seeked')), seekMs)
    },
  })
  vi.spyOn(document, 'createElement').mockReturnValue(el as never)
  return { el, seeks }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Film', () => {
  it('waits for a frame a busy computer is slow to bring', async () => {
    const { el } = fakePlayer(12_000)
    const got = vi.fn()
    void new Film('v.mp4').frame(1).then(got)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(got).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(got).toHaveBeenCalledWith(el)
  })

  it('stays at its last frame once one never comes, and does not wait for the rest', async () => {
    const { el, seeks } = fakePlayer(null)
    const film = new Film('v.mp4')
    const first = film.frame(1)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await first).toBe(el)
    expect(await film.frame(2)).toBe(el)
    expect(seeks).toEqual([1])
  })

  it('shows the last frame at the very end, and does not seek to where it stands', async () => {
    const { seeks } = fakePlayer(5)
    const film = new Film('v.mp4')
    for (const seconds of [10, 12]) {
      const frame = film.frame(seconds)
      await vi.advanceTimersByTimeAsync(10)
      await frame
    }
    expect(seeks).toEqual([9.999])
  })
})
