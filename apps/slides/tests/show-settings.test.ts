// What a show plays and where it starts, by Set Up Show; the custom shows as the file lists them;
// and the ink a show leaves behind.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActionCtx, SlideShowState } from '../src/renderer/action-context'
import { parseSlideRange } from '../src/renderer/show-setup'
import {
  applyShowSetup,
  commitCustomShows,
  exitSlideShow,
  playCustomShow,
  startPresenterView,
  startRehearseShow,
  startSlideShow,
  switchPresenterToShow,
  switchShowToPresenter,
} from '../src/renderer/show-actions'
import { DEFAULT_SHOW_SETUP, type ShowSetup } from '../src/renderer/show-auto-advance'
import {
  computePlayOrder,
  hiddenSlideAfter,
  showAnimations,
  showTypeRules,
  toStoredShows,
} from '../src/renderer/slideshow-utils'

const setup = (over: Partial<ShowSetup> = {}): ShowSetup => ({ ...DEFAULT_SHOW_SETUP, ...over })

function ctxWith(over: Partial<ActionCtx> = {}) {
  let show: SlideShowState | null = null
  let presenter: SlideShowState | null = null
  const ctx = {
    slides: [{}, {}, {}, {}],
    current: 0,
    slideShow: null,
    presenter: null,
    showSetup: setup(),
    customShows: [],
    setEditing: vi.fn(),
    setCtxMenu: vi.fn(),
    setCurrent: vi.fn(),
    setCustomShowDlgOpen: vi.fn(),
    setCustomShows: vi.fn(),
    setShowSetup: vi.fn(),
    setSlides: vi.fn(),
    setDirty: vi.fn(),
    setStatus: vi.fn(),
    setSlideShow: (s: SlideShowState | null) => (show = s),
    setPresenter: (s: SlideShowState | null) => (presenter = s),
    ...over,
  } as unknown as ActionCtx
  return { ctx, show: () => show, presenter: () => presenter }
}

const api = (calls: object) => {
  ;(window as unknown as { slidesApi: object }).slidesApi = calls
}

afterEach(() => document.body.classList.remove('show-curtain'))

describe('the slide range', () => {
  it('takes whole slide numbers inside the deck, first not after last', () => {
    expect(parseSlideRange('2', '4', 5)).toEqual({ start: 2, end: 4 })
    expect(parseSlideRange(' 3 ', '3', 5)).toEqual({ start: 3, end: 3 })
    for (const [from, to] of [
      ['4', '2'],
      ['0', '2'],
      ['1', '6'],
      ['1.5', '2'],
      ['', '2'],
    ])
      expect(parseSlideRange(from!, to!, 5)).toBeNull()
  })
})

describe('starting a show', () => {
  it('plays the range Set Up Show names, and the whole deck from a slide outside it', () => {
    const showSetup = setup({ range: { start: 2, end: 3 } })
    const { ctx, show } = ctxWith({ showSetup })
    startSlideShow(ctx, true)
    expect(show()).toEqual({ startAt: 1, customOrder: [1, 2] })
    const outside = ctxWith({ showSetup, current: 3 })
    startSlideShow(outside.ctx, false)
    expect(outside.show()).toEqual({ startAt: 3 })
    const rehearsal = ctxWith({ showSetup })
    startRehearseShow(rehearsal.ctx)
    expect(rehearsal.show()).toEqual({ startAt: 1, customOrder: [1, 2], rehearse: true })
  })

  it('plays the custom show it names, and everything once that show is gone', () => {
    const showSetup = setup({ customShow: 4 })
    const customShows = [{ id: '4', name: 'Short', slideIndices: [3, 1, 9] }]
    const named = ctxWith({ showSetup, customShows })
    startSlideShow(named.ctx, true)
    expect(named.show()).toEqual({ startAt: 3, customOrder: [3, 1] })
    const gone = ctxWith({ showSetup })
    startSlideShow(gone.ctx, true)
    expect(gone.show()).toEqual({ startAt: 0 })
  })

  it('a custom show plays its own slides, and nothing starts over a running show', () => {
    const { ctx, show } = ctxWith()
    playCustomShow(ctx, { id: 'a', name: 'A', slideIndices: [3, 0] })
    expect(show()).toEqual({ startAt: 3, customOrder: [3, 0] })
    const busy = ctxWith({ slideShow: { startAt: 0 } })
    startSlideShow(busy.ctx, true)
    startPresenterView(busy.ctx, true)
    expect(busy.show()).toBeNull()
    expect(busy.presenter()).toBeNull()
  })

  it('goes on in the other view with the slides it was playing', () => {
    const order = { startAt: 3, customOrder: [3, 0] }
    const there = ctxWith({ slideShow: order })
    switchShowToPresenter(there.ctx, 0)
    expect(there.presenter()).toEqual({ startAt: 0, customOrder: [3, 0] })
    const back = ctxWith({ presenter: order })
    switchPresenterToShow(back.ctx, 0)
    expect(back.show()).toEqual({ startAt: 0, customOrder: [3, 0] })
  })
})

describe('the rules of a show', () => {
  it("a kiosk always loops, a rehearsal is always the speaker's and runs once", () => {
    expect(showTypeRules(setup({ type: 'kiosk' }), true)).toEqual({
      kiosk: true,
      windowed: false,
      loop: true,
    })
    expect(showTypeRules(setup({ type: 'window' }), true).windowed).toBe(true)
    expect(showTypeRules(setup({ type: 'kiosk', loop: true }), false)).toEqual({
      kiosk: false,
      windowed: false,
      loop: false,
    })
  })
  it('without animation the media still play', () => {
    const effects = [{ effect: 'fade' }, { effect: 'mediaPlay' }]
    expect(showAnimations(effects, setup({ showAnimation: false }))).toEqual([effects[1]])
    expect(showAnimations(effects, setup())).toEqual(effects)
  })
  it('H finds the hidden slide right after this one', () => {
    const slides = [{}, { hidden: true }, {}]
    const order = computePlayOrder(slides, 0)
    expect(order).toEqual([0, 2])
    expect(hiddenSlideAfter(slides, 0, order)).toBe(1)
    expect(hiddenSlideAfter(slides, 2, order)).toBeNull()
    expect(computePlayOrder(slides, 0, undefined, new Set([1]))).toEqual([0, 1, 2])
  })
})

describe('Set Up Show and the custom shows go into the file', () => {
  it("writes the setup without what is only this session's", async () => {
    const setShowSetup = vi.fn(async () => true)
    api({ setShowSetup })
    const { ctx } = ctxWith()
    await applyShowSetup(ctx, setup({ loop: true, everySec: 5 }))
    const { everySec: _session, ...file } = setup({ loop: true })
    expect(setShowSetup).toHaveBeenCalledWith(file)
    expect(ctx.setDirty).toHaveBeenCalledWith(true)
  })

  it('a deck that already says so stays clean', async () => {
    api({ setShowSetup: async () => false })
    const { ctx } = ctxWith()
    await applyShowSetup(ctx, setup({ everySec: 5 }))
    expect(ctx.setDirty).not.toHaveBeenCalled()
  })

  it('numbers the new shows round the ones the file has, and drops one with no slides', () => {
    const stored = toStoredShows(
      [
        { id: '0', name: 'First', slideIndices: [0] },
        { id: 'cs-x', name: '', slideIndices: [2, 9, 1] },
        { id: 'cs-y', name: 'Empty', slideIndices: [] },
      ],
      4,
      (n) => `Show ${n}`,
    )
    expect(stored).toEqual([
      { id: 0, name: 'First', slideIndexes: [0] },
      { id: 1, name: 'Show 2', slideIndexes: [2, 1] },
    ])
  })

  it("writes the list once, when it differs from the file's", async () => {
    const setCustomShows = vi.fn(async () => true)
    api({ setCustomShows, getShowSetup: async () => null })
    const { ctx } = ctxWith()
    const inFile = { current: '[]' }
    const shows = [{ id: 'cs-a', name: 'A', slideIndices: [1] }]
    await commitCustomShows(ctx, shows, inFile)
    expect(setCustomShows).toHaveBeenCalledWith([{ id: 0, name: 'A', slideIndexes: [1] }])
    expect(ctx.setCustomShows).toHaveBeenLastCalledWith([{ id: '0', name: 'A', slideIndices: [1] }])
    await commitCustomShows(ctx, [{ id: '0', name: 'A', slideIndices: [1] }], inFile)
    expect(setCustomShows).toHaveBeenCalledTimes(1)
  })
})

describe('leaving a show', () => {
  it('goes to the slide it ended on, and writes no ink when there is none', () => {
    const addInkToSlides = vi.fn()
    api({ addInkToSlides })
    const { ctx, show } = ctxWith({ slideShow: { startAt: 0 } })
    exitSlideShow(ctx, 2)
    expect(show()).toBeNull()
    expect(ctx.setCurrent).toHaveBeenCalledWith(2)
    expect(addInkToSlides).not.toHaveBeenCalled()
  })
})
