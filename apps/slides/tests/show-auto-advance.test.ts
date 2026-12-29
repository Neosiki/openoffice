// Set Up Slide Show: the auto-advance rules (pure module), the dialog's result,
// and the show actually moving on its own under fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-konva', () => {
  const stub = () => null
  return { Stage: stub, Layer: stub, Rect: stub, Group: stub, Image: stub, Path: stub }
})
vi.mock('../src/renderer/components/AnimatedSlide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/AnimatedSlide')>()),
  AnimatedSlideStage: () => null,
}))
vi.mock('../src/renderer/SlideThumb', () => ({ SlideThumb: () => null }))

import {
  DEFAULT_SHOW_SETUP,
  MIN_SLIDE_MS,
  SHOW_INTERVAL_MAX_SEC,
  SHOW_INTERVAL_MIN_SEC,
  SlideClock,
  armAutoAdvance,
  parseIntervalSec,
  planAutoAdvance,
  showSetupOf,
  slideAutoMs,
  type ShowSetup,
} from '../src/renderer/show-auto-advance'
import { setupFromDialog, type ShowSetupForm } from '../src/renderer/components/SetUpShowDialog'
import { SlideShowView } from '../src/renderer/components/SlideShowView'
import {
  blankSlides,
  effect,
  mountView,
  pass,
  press,
  stubShowApi,
  timing,
  unmountViews,
  type ShowDeck,
} from './show-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const interval = (sec: number, loop = false): ShowSetup => ({
  ...DEFAULT_SHOW_SETUP,
  everySec: sec,
  loop,
})
const manual: ShowSetup = { ...DEFAULT_SHOW_SETUP, useTimings: false }

describe('parseIntervalSec', () => {
  it('accepts whole seconds inside the range', () => {
    expect(parseIntervalSec('20')).toBe(20)
    expect(parseIntervalSec(' 1 ')).toBe(SHOW_INTERVAL_MIN_SEC)
    expect(parseIntervalSec(String(SHOW_INTERVAL_MAX_SEC))).toBe(SHOW_INTERVAL_MAX_SEC)
  })
  it('rejects empty, fractional, negative and out-of-range values', () => {
    for (const s of ['', '0', '-5', '2.5', '1e2', 'abc', String(SHOW_INTERVAL_MAX_SEC + 1)]) {
      expect(parseIntervalSec(s)).toBeNull()
    }
  })
})

describe('the setup a show runs by', () => {
  it('is what the file says of it; a deck that says nothing plays by its timings', () => {
    expect(showSetupOf(null)).toEqual(DEFAULT_SHOW_SETUP)
    expect(DEFAULT_SHOW_SETUP.useTimings).toBe(true)
    const { everySec: _none, ...file } = manual
    expect(showSetupOf(file)).toEqual(manual)
  })
  it('keeps the time chosen for this session over what the file says', () => {
    expect(showSetupOf(null, 12).everySec).toBe(12)
  })
})

describe('slideAutoMs', () => {
  it('manual never advances', () => {
    expect(slideAutoMs(manual, 5000)).toBeNull()
  })
  it('interval gives every slide the same time, clamped to the range', () => {
    expect(slideAutoMs(interval(20), null)).toBe(20_000)
    expect(slideAutoMs(interval(20), 3000)).toBe(20_000)
    expect(slideAutoMs(interval(0), null)).toBe(SHOW_INTERVAL_MIN_SEC * 1000)
    expect(slideAutoMs(interval(99_999), null)).toBe(SHOW_INTERVAL_MAX_SEC * 1000)
  })
  it('a kiosk show has no one to press on: it goes by the timings', () => {
    expect(slideAutoMs({ ...manual, type: 'kiosk' }, 5000)).toBe(5000)
  })
  it('timings play the saved time and wait on slides without one', () => {
    expect(slideAutoMs(DEFAULT_SHOW_SETUP, 4200)).toBe(4200)
    expect(slideAutoMs(DEFAULT_SHOW_SETUP, 0)).toBe(0)
    expect(slideAutoMs(DEFAULT_SHOW_SETUP, null)).toBeNull()
    expect(slideAutoMs(DEFAULT_SHOW_SETUP, undefined)).toBeNull()
  })
})

describe('planAutoAdvance', () => {
  const base = { slideMs: 4000, shownMs: 0, held: false, ended: false, playing: false, stepsMs: [] }
  it('turns the page when the time of the slide is up', () => {
    expect(planAutoAdvance(base)).toEqual({ kind: 'turn', delayMs: 4000 })
    expect(planAutoAdvance({ ...base, shownMs: 1500 })).toEqual({ kind: 'turn', delayMs: 2500 })
    expect(planAutoAdvance({ ...base, shownMs: 9000 })).toEqual({ kind: 'turn', delayMs: 0 })
  })
  it('shares what the effects leave of it out evenly: before each click step, and after the last', () => {
    // 4 s with two steps of half a second: a second before each, and one at the end
    const two = { ...base, stepsMs: [500, 500] }
    expect(planAutoAdvance(two)).toEqual({ kind: 'step', delayMs: 1000 })
    expect(planAutoAdvance({ ...base, shownMs: 1500, stepsMs: [500] })).toEqual({
      kind: 'step',
      delayMs: 1000,
    })
    expect(planAutoAdvance({ ...base, shownMs: 3000 })).toEqual({ kind: 'turn', delayMs: 1000 })
  })
  it('effects longer than the slide follow one another with no wait', () => {
    expect(planAutoAdvance({ ...base, stepsMs: [3000, 3000] })).toEqual({
      kind: 'step',
      delayMs: 0,
    })
  })
  it('a slide of no time still shows for a moment', () => {
    expect(planAutoAdvance({ ...base, slideMs: 0 })).toEqual({
      kind: 'turn',
      delayMs: MIN_SLIDE_MS,
    })
  })
  it('does nothing while held, playing, ended or without a time', () => {
    expect(planAutoAdvance({ ...base, held: true })).toBeNull()
    expect(planAutoAdvance({ ...base, playing: true, stepsMs: [500] })).toBeNull()
    expect(planAutoAdvance({ ...base, ended: true })).toBeNull()
    expect(planAutoAdvance({ ...base, slideMs: null })).toBeNull()
  })
})

describe('SlideClock', () => {
  it('runs from the first moment nothing holds the slide, and stands still over every hold', () => {
    const clock = new SlideClock()
    expect(clock.at('1', true, 1000)).toBe(0)
    expect(clock.at('1', false, 3000)).toBe(0)
    expect(clock.at('1', false, 3400)).toBe(400)
    expect(clock.at('1', true, 3500)).toBe(500)
    expect(clock.at('1', false, 9000)).toBe(500)
    expect(clock.at('1', false, 9100)).toBe(600)
  })
  it('starts at nothing for another slide', () => {
    const clock = new SlideClock()
    clock.at('1', false, 0)
    expect(clock.at('2', false, 700)).toBe(0)
    expect(clock.at('2', false, 800)).toBe(100)
  })
})

describe('armAutoAdvance', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('fires once after the delay', () => {
    const fire = vi.fn()
    armAutoAdvance({ kind: 'turn', delayMs: 1000 }, fire)
    vi.advanceTimersByTime(999)
    expect(fire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fire).toHaveBeenCalledWith('turn')
    vi.advanceTimersByTime(5000)
    expect(fire).toHaveBeenCalledTimes(1)
  })
  it('disarming cancels the pending fire', () => {
    const fire = vi.fn()
    const disarm = armAutoAdvance({ kind: 'step', delayMs: 500 }, fire)
    disarm()
    vi.advanceTimersByTime(1000)
    expect(fire).not.toHaveBeenCalled()
  })
  it('a null plan arms nothing', () => {
    const fire = vi.fn()
    armAutoAdvance(null, fire)()
    vi.advanceTimersByTime(10_000)
    expect(fire).not.toHaveBeenCalled()
  })
})

describe('setupFromDialog', () => {
  const form: ShowSetupForm = {
    setup: DEFAULT_SHOW_SETUP,
    which: 'all',
    from: '1',
    to: '5',
    show: '',
    advance: 'timings',
    seconds: '20',
  }
  const from = (over: Partial<ShowSetupForm>) => setupFromDialog({ ...form, ...over }, 5)
  it('builds the setup from the dialog fields', () => {
    expect(from({})).toEqual(DEFAULT_SHOW_SETUP)
    expect(from({ advance: 'manual' })).toEqual(manual)
    expect(from({ which: 'range', from: '2', to: '4' })?.range).toEqual({ start: 2, end: 4 })
    expect(from({ which: 'custom', show: '3' })?.customShow).toBe(3)
  })
  it("a time for every slide is this session's: what the file says of timings stays", () => {
    expect(from({ advance: 'every', seconds: '30' })).toEqual(interval(30))
    expect(from({ setup: manual, advance: 'every', seconds: '30' })).toEqual({
      ...manual,
      everySec: 30,
    })
  })
  it('refuses a field that is not valid only where it counts', () => {
    expect(from({ advance: 'every', seconds: '0' })).toBeNull()
    expect(from({ advance: 'timings', seconds: '' })).toEqual(DEFAULT_SHOW_SETUP)
    expect(from({ which: 'range', from: '4', to: '2' })).toBeNull()
    expect(from({ which: 'all', from: '4', to: '2' })).toEqual(DEFAULT_SHOW_SETUP)
  })
})

// ── The show itself ─────────────────────────────────────────────────────────

describe('slide show auto-advance', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    unmountViews()
    vi.useRealTimers()
  })

  async function mountShow(setup: ShowSetup, startAt = 0, deck: ShowDeck = {}) {
    stubShowApi(deck)
    const onExit = vi.fn()
    const slides = blankSlides(3)
    const host = await mountView(SlideShowView, {
      slides,
      images: new Map(),
      startAt,
      onExit,
      setup,
    })
    const show = host.querySelector('.slideshow') as HTMLElement
    const counter = () => show.querySelector('.ss-counter')?.textContent ?? null
    // the reveal waits on a requestAnimationFrame after the fullscreen IPC settles
    for (let i = 0; i < 40 && !counter(); i++) await pass(16)
    expect(counter()).toBe(`${startAt + 1} / 3`)
    return { show, counter, onExit }
  }

  it('manual mode never turns the page on its own', async () => {
    const { counter } = await mountShow(manual, 0, { timings: [timing({ advanceMs: 1000 })] })
    await pass(60_000)
    expect(counter()).toBe('1 / 3')
  })

  it('every N seconds turns the page after N seconds', async () => {
    const { counter } = await mountShow(interval(20))
    await pass(19_900)
    expect(counter()).toBe('1 / 3')
    await pass(150)
    expect(counter()).toBe('2 / 3')
    await pass(20_000)
    expect(counter()).toBe('3 / 3')
  })

  it('manual navigation restarts the countdown', async () => {
    const { counter } = await mountShow(interval(2))
    await pass(1500)
    press('ArrowRight')
    expect(counter()).toBe('2 / 3')
    await pass(1500)
    expect(counter()).toBe('2 / 3')
    await pass(550)
    expect(counter()).toBe('3 / 3')
  })

  it('a blank screen holds the show, which goes on with the time it had left', async () => {
    const { show, counter } = await mountShow(interval(2))
    await pass(1200)
    press('b')
    await pass(10_000)
    expect(counter()).toBe('1 / 3')
    press('b')
    expect(show.querySelector('.ss-black')).toBeNull()
    await pass(600)
    expect(counter()).toBe('1 / 3')
    await pass(250)
    expect(counter()).toBe('2 / 3')
  })

  it('stops on the end screen without exiting', async () => {
    const { show, onExit } = await mountShow(interval(1), 2)
    await pass(1050)
    expect(show.querySelector('.ss-end')).not.toBeNull()
    await pass(60_000)
    expect(onExit).not.toHaveBeenCalled()
  })

  it('loop wraps the last slide back to the first', async () => {
    const { show, counter } = await mountShow(interval(1, true), 2)
    await pass(1050)
    expect(show.querySelector('.ss-end')).toBeNull()
    expect(counter()).toBe('1 / 3')
  })

  it('saved timings advance only the slides that have one', async () => {
    const timed = timing({ advanceMs: 1000 })
    const { show, counter } = await mountShow(DEFAULT_SHOW_SETUP, 0, {
      timings: [timed, timing(), timed],
    })
    await pass(1050)
    expect(counter()).toBe('2 / 3')
    await pass(30_000)
    expect(counter()).toBe('2 / 3')
    press('ArrowRight')
    await pass(1050)
    expect(show.querySelector('.ss-end')).not.toBeNull()
  })

  it('plays the click steps within the time of the slide', async () => {
    const { counter } = await mountShow(DEFAULT_SHOW_SETUP, 0, {
      timings: [timing({ advanceMs: 4000 })],
      anims: [[effect(), effect({ sourceId: 'b' })]],
    })
    await pass(3900)
    expect(counter()).toBe('1 / 3')
    await pass(200)
    expect(counter()).toBe('2 / 3')
  })

  it('stays past its time for effects that take longer', async () => {
    const { counter } = await mountShow(DEFAULT_SHOW_SETUP, 0, {
      timings: [timing({ advanceMs: 1000 })],
      anims: [[effect({ durationMs: 3000 })]],
    })
    await pass(2900)
    expect(counter()).toBe('1 / 3')
    await pass(250)
    expect(counter()).toBe('2 / 3')
  })
})
