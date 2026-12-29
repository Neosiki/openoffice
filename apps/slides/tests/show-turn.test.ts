// The page turn of a running show: the transition into a page, what a press does while it plays,
// and what waits for it to end. The rules are PowerPoint's for Windows, as measured on its show.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'

const shown = vi.hoisted(() => ({
  states: new Map<string, { hidden: boolean }>(),
  plays: [] as Array<{ kind: string; back: boolean }>,
}))
vi.mock('react-konva', () => {
  const stub = () => null
  return { Stage: stub, Layer: stub, Rect: stub, Group: stub, Image: stub, Path: stub }
})
vi.mock('../src/renderer/components/AnimatedSlide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/AnimatedSlide')>()),
  AnimatedSlideStage: ({ states }: { states: typeof shown.states }) => {
    shown.states = states
    return null
  },
}))
vi.mock('../src/renderer/SlideThumb', () => ({ SlideThumb: () => null }))
// jsdom has no 2D canvas: the transition is stood in for by a clock of its duration
vi.mock('../src/renderer/components/TransitionCanvas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/TransitionCanvas')>()),
  TransitionCanvas: (p: {
    play: { kind: string; durationMs: number }
    back: boolean
    onDone: () => void
  }) => {
    useEffect(() => {
      shown.plays.push({ kind: p.play.kind, back: p.back })
      const timer = setTimeout(p.onDone, p.play.durationMs)
      return () => clearTimeout(timer)
    }, [])
    return null
  },
}))

import { SlideShowView } from '../src/renderer/components/SlideShowView'
import { turnPlay, turnSyncOf, type PageTurn } from '../src/renderer/show-turn'
import {
  finishRehearse,
  rehearseAfterTransition,
  startRehearse,
  switchRehearsePage,
} from '../src/renderer/slideshow-utils'
import {
  blankSlides,
  effect,
  mountView,
  pass,
  press,
  stubShowApi,
  through,
  timing,
  unmountViews,
  type ShowDeck,
} from './show-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('what plays on a page turn', () => {
  const morph = { kind: 'morph' as const, variant: null, durationMs: 2000 }
  it('is the transition of the slide come to, and nothing for one without', () => {
    const wipe = { kind: 'wipe', variant: 'fromLeft', durationMs: 700 } as const
    expect(turnPlay({ to: 1, from: 0, transition: wipe }, 0)).toMatchObject(wipe)
    expect(turnPlay({ to: 1, from: 0, transition: timing().transition }, 0)).toBeNull()
    expect(turnPlay({ to: 1, from: 0 }, 0)).toBeNull()
  })
  it('a slide with no other to morph from fades in', () => {
    expect(turnPlay({ to: 1, from: 0, transition: morph }, 0)?.kind).toBe('morph')
    for (const from of [null, 1]) {
      expect(turnPlay({ to: 1, from, transition: morph }, 0)).toMatchObject({
        kind: 'fade',
        durationMs: 2000,
      })
    }
  })
  it('is told to the audience window while it plays, and that a press cut it short', () => {
    const play = turnPlay({ to: 1, from: 0, transition: morph }, 0)
    const turn: PageTurn = { nonce: 4, from: 0, to: 1, play, back: false, cut: false }
    expect(turnSyncOf(turn, null)).toEqual({ nonce: 4, from: 0, play })
    expect(turnSyncOf({ ...turn, play: null }, play)).toBeUndefined()
    expect(turnSyncOf({ ...turn, play: null, cut: true, back: true }, play)).toEqual({
      nonce: 4,
      from: 0,
      play,
      cut: true,
      back: true,
    })
  })
})

describe('a show that turns its pages through transitions', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    shown.plays.length = 0
  })
  afterEach(() => {
    unmountViews()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function mountShow(deck: ShowDeck, startAt = 0) {
    stubShowApi(deck)
    const host = await mountView(SlideShowView, {
      slides: blankSlides(3),
      images: new Map(),
      startAt,
      onExit: vi.fn(),
    })
    const counter = () => host.querySelector('.ss-counter')?.textContent ?? null
    for (let i = 0; i < 40 && !counter(); i++) await pass(16)
    expect(counter()).toBe(`${startAt + 1} / 3`)
    return { counter }
  }
  const hidden = (id: string) => shown.states.get(id)?.hidden

  it('a 4 s transition plays out, then the slide stays its 1.2 s', async () => {
    const { counter } = await mountShow({ timings: [timing(), through(4000, { advanceMs: 1200 })] })
    press('ArrowRight')
    await pass(5150)
    expect(counter()).toBe('2 / 3')
    await pass(100)
    expect(counter()).toBe('3 / 3')
  })

  it('the slide a show opens on comes in through its transition too, wherever it starts', async () => {
    const { counter } = await mountShow(
      { timings: [timing(), through(1000, { advanceMs: 500 })] },
      1,
    )
    expect(shown.plays).toEqual([{ kind: 'push', back: false }])
    await pass(1400)
    expect(counter()).toBe('2 / 3')
    await pass(150)
    expect(counter()).toBe('3 / 3')
  })

  it('effects that begin by themselves wait for it to end', async () => {
    await mountShow({
      timings: [through(1000)],
      anims: [[effect({ trigger: 'afterPrev' })]],
    })
    await pass(900)
    expect(hidden('a')).toBe(true)
    await pass(200)
    expect(hidden('a')).toBe(false)
  })

  it('a press while it plays only ends it, whichever way the press goes', async () => {
    const { counter } = await mountShow({
      timings: [timing(), through(4000), through(4000)],
      anims: [[], [effect()]],
    })
    press('ArrowRight')
    await pass(300)
    press('ArrowRight')
    expect(counter()).toBe('2 / 3')
    expect(hidden('a')).toBe(true)
    // the next press plays the first step of the page
    press('ArrowRight')
    await pass(600)
    expect(hidden('a')).toBe(false)
    press('ArrowRight')
    expect(counter()).toBe('3 / 3')
    await pass(300)
    press('ArrowLeft')
    expect(counter()).toBe('3 / 3')
  })

  it('back undoes the steps of a page one by one, then leaves it by its own transition run back', async () => {
    const { counter } = await mountShow({
      timings: [through(100), through(200)],
      anims: [[effect({ sourceId: 'one' })], [effect(), effect({ sourceId: 'b' })]],
    })
    await pass(150)
    press('ArrowRight')
    await pass(600)
    press('ArrowRight')
    await pass(250)
    expect(counter()).toBe('2 / 3')
    for (const _ of [1, 2]) {
      press('ArrowRight')
      await pass(600)
    }
    expect([hidden('a'), hidden('b')]).toEqual([false, false])
    press('ArrowLeft')
    expect([hidden('a'), hidden('b')]).toEqual([false, true])
    press('ArrowLeft')
    expect([hidden('a'), hidden('b')]).toEqual([true, true])
    expect(counter()).toBe('2 / 3')
    press('ArrowLeft')
    expect(counter()).toBe('1 / 3')
    // the page gone back to is as it was left, everything on it played
    expect(hidden('one')).toBe(false)
    expect(shown.plays.at(-1)).toEqual({ kind: 'push', back: true })
    expect(shown.plays).toHaveLength(3)
  })

  it('a page jumped to plays from its beginning', async () => {
    const { counter } = await mountShow({
      timings: [through(100), timing(), through(100)],
      anims: [[effect()]],
    })
    await pass(150)
    press('ArrowRight')
    await pass(600)
    press('End')
    await pass(150)
    expect(counter()).toBe('3 / 3')
    press('Home')
    await pass(150)
    expect(counter()).toBe('1 / 3')
    expect(hidden('a')).toBe(true)
    expect(shown.plays.map((p) => p.back)).toEqual([false, false, false])
  })

  it('no transition plays where motion is to be reduced', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { counter } = await mountShow({ timings: [through(4000, { advanceMs: 500 })] })
    expect(shown.plays).toEqual([])
    await pass(550)
    expect(counter()).toBe('2 / 3')
  })
})

describe('rehearsed time of a slide entered through a transition', () => {
  it('is counted from the end of the transition, so the timed show plays the slide as long as it was rehearsed', () => {
    let timing = startRehearse(2, 0, 0)
    timing = switchRehearsePage(timing, 1, 2000, true)
    timing = rehearseAfterTransition(timing, 6000)
    expect(finishRehearse(timing, 9000)).toEqual([2, 3])
  })

  it('a slide left while its transition still plays is visited with none of the transition counted', () => {
    let timing = startRehearse(3, 0, 0)
    timing = switchRehearsePage(timing, 1, 2000, true)
    timing = switchRehearsePage(timing, 2, 3500, true)
    timing = rehearseAfterTransition(timing, 5000)
    expect(timing.perPageMs[1]).toBe(1)
    expect(finishRehearse(timing, 9000)).toEqual([2, 1, 4])
  })

  it('a transition replayed into the slide already showing is left out of its time', () => {
    let timing = startRehearse(1, 0, 0)
    timing = switchRehearsePage(timing, timing.currentIndex, 2000, true)
    timing = rehearseAfterTransition(timing, 6000)
    expect(finishRehearse(timing, 9000)).toEqual([5])
  })

  it('a transition that ends with none pending keeps the time already on the slide', () => {
    const timing = switchRehearsePage(startRehearse(2, 0, 0), 1, 2000)
    expect(rehearseAfterTransition(timing, 6000)).toBe(timing)
    expect(finishRehearse(timing, 9000)).toEqual([2, 7])
  })
})
