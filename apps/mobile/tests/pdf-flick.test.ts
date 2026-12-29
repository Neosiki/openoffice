// Telling a flick through the document from reading on (view/flick.ts), in numbers.
import { describe, expect, it } from 'vitest'
import { flickTo, restAt, type Flick } from '../src/renderer/editors/pdf/view/flick'

const SCREEN = 800

/** Moves on at `speed` screens a second for `ms`, with an event every `every` ms. */
function move(state: Flick, speed: number, ms: number, every = 16) {
  const { at, time } = state.steps.at(-1)!
  const seen: boolean[] = []
  for (let t = every; t <= ms; t += every) {
    state = flickTo(state, at + (speed * SCREEN * t) / 1000, time + t, SCREEN)
    seen.push(state.rushing)
  }
  return { state, seen }
}

describe('a flick through the pages', () => {
  it('is one once it went on fast for more than a screen and a half', () => {
    const { seen } = move(restAt(0, 0), 8, 400)
    expect(seen[0]).toBe(false)
    const begins = seen.indexOf(true)
    // 1.5 screens at 8 screens a second
    expect((begins + 1) * 16).toBeGreaterThan(187)
    expect((begins + 1) * 16).toBeLessThan(230)
    expect(seen.slice(begins)).not.toContain(false)
  })

  it('is none while a finger drags the pages, however far', () => {
    expect(move(restAt(0, 0), 1.8, 5000).seen).not.toContain(true)
    // quicker, but still with an eye on the pages
    expect(move(restAt(0, 0), 2.8, 5000).seen).not.toContain(true)
  })

  it('is none for one page turned, which is fast but a screen long', () => {
    let state = restAt(0, 0)
    for (let page = 0; page < 5; page++) {
      const turned = move(state, 5, 200)
      expect(turned.seen).not.toContain(true)
      // the page lies still for a moment before the next one
      state = move(turned.state, 0, 160).state
    }
  })

  it('is none for a jump, also with an event or two after it', () => {
    let state = flickTo(restAt(0, 0), 50 * SCREEN, 5, SCREEN)
    expect(state.rushing).toBe(false)
    state = flickTo(state, 50 * SCREEN, 10, SCREEN)
    expect(state.rushing).toBe(false)
  })

  it('ends when it slows down, before it stops', () => {
    const flung = move(restAt(0, 0), 8, 480).state
    expect(flung.rushing).toBe(true)
    // not at once for a speed in between: it would go on and off
    expect(move(flung, 2.5, 320).seen).not.toContain(false)
    expect(move(flung, 1.5, 160).seen.at(-1)).toBe(false)
  })

  it('is told when events come late, as they do while something keeps the screen busy', () => {
    const { seen } = move(restAt(0, 0), 6, 2000, 250)
    expect(seen.slice(1)).not.toContain(false)
  })

  it('is not over for one event with an old place, after a busy moment', () => {
    let state = move(restAt(0, 0), 8, 480).state
    const { at, time } = state.steps.at(-1)!
    state = flickTo(state, at + 20, time + 700, SCREEN)
    expect(state.rushing).toBe(true)
    state = flickTo(state, at + 5 * SCREEN, time + 716, SCREEN)
    expect(state.rushing).toBe(true)
    // where it was slow last is still where it came from
    expect(state.from).toBe(0)
  })

  it('counts the way back like the way there', () => {
    const back = move(restAt(40 * SCREEN, 0), -8, 480)
    expect(back.state.rushing).toBe(true)
  })
})
