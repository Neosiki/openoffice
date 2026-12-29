// Presenter View drives the audience window: the two are mounted side by side here, the
// presenter's broadcasts handed to the audience as the main process does.
import { act, createElement, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudienceNavAction, ShowSyncState } from '../src/shared/ipc'

vi.mock('react-konva', () => {
  const stub = () => null
  return { Stage: stub, Layer: stub, Rect: stub, Group: stub, Image: stub, Path: stub }
})
vi.mock('../src/renderer/components/AnimatedSlide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/AnimatedSlide')>()),
  AnimatedSlideStage: ({ states }: { states: Map<string, { hidden: boolean }> }) =>
    createElement('i', {
      className: 'stage',
      'data-hidden': [...states].flatMap(([id, st]) => (st.hidden ? [id] : [])).join(),
    }),
}))
vi.mock('../src/renderer/SlideThumb', () => ({ SlideThumb: () => null }))
vi.mock('../src/renderer/doc-fonts', () => ({ syncPrivateFonts: () => Promise.resolve() }))
// jsdom has no 2D canvas: the transition is stood in for by a clock of its duration
vi.mock('../src/renderer/components/TransitionCanvas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/TransitionCanvas')>()),
  TransitionCanvas: (p: {
    play: { kind: string; durationMs: number }
    back: boolean
    onDone: () => void
  }) => {
    useEffect(() => {
      const timer = setTimeout(p.onDone, p.play.durationMs)
      return () => clearTimeout(timer)
    }, [])
    return createElement('i', {
      className: 'turn',
      'data-play': `${p.play.kind}${p.back ? ' back' : ''}`,
    })
  },
}))

import { AudienceView } from '../src/renderer/components/AudienceView'
import { PresenterView } from '../src/renderer/components/PresenterView'
import {
  blankSlides,
  effect,
  mountView,
  pass,
  stubShowApi,
  through,
  timing,
  unmountViews,
  type ShowDeck,
} from './show-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// jsdom does not scroll
Element.prototype.scrollIntoView ??= () => {}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  unmountViews()
  vi.useRealTimers()
})

async function mountBoth(deck: ShowDeck, slides = blankSlides(3)) {
  let nav: (action: AudienceNavAction) => void = () => {}
  let sync: (state: ShowSyncState) => void = () => {}
  let last: ShowSyncState | null = null
  const sent: ShowSyncState[] = []
  stubShowApi(deck, {
    getRenderSlides: () => Promise.resolve(slides),
    getNotes: () => Promise.resolve(''),
    presenterStart: () => Promise.resolve({ audience: true }),
    presenterEnd: () => Promise.resolve(),
    presenterInk: () => {},
    presenterSync: (state: ShowSyncState) => {
      // what crosses to the other window is a copy
      last = structuredClone(state)
      sent.push(last)
      sync(last)
    },
    onAudienceNav: (cb: typeof nav) => {
      nav = cb
      return () => {}
    },
    onShowSync: (cb: typeof sync) => {
      sync = cb
      return () => {}
    },
    onShowInk: () => () => {},
    audienceReady: () => Promise.resolve(last),
    audienceNav: (action: AudienceNavAction) => nav(action),
  })
  const presenter = await mountView(PresenterView, {
    slides,
    images: new Map(),
    startAt: 0,
    onExit: vi.fn(),
  })
  for (let i = 0; i < 40 && !last; i++) await pass(16)
  expect(last).toMatchObject({ idx: 0 })
  const audience = await mountView(AudienceView, {})
  await pass(32)
  const look = (host: HTMLElement) => ({
    hidden: host.querySelector('.stage')?.getAttribute('data-hidden') ?? null,
    turn: host.querySelector('.turn')?.getAttribute('data-play') ?? null,
  })
  return {
    sent,
    audience,
    /** What each window shows */
    both: () => [look(presenter), look(audience)],
    press: async (action: AudienceNavAction) => {
      act(() => nav(action))
      await pass(32)
    },
  }
}

describe('the audience window follows the presenter', () => {
  it('through the steps of a page and back', async () => {
    const { both, press } = await mountBoth({
      anims: [[effect(), effect({ sourceId: 'b' })]],
    })
    const is = (hidden: string) => {
      const view = { hidden, turn: null }
      expect(both()).toEqual([view, view])
    }
    is('a,b')
    await press('next')
    await pass(600)
    is('b')
    await press('next')
    await pass(600)
    is('')
    await press('prev')
    is('b')
    await press('prev')
    is('a,b')
  })

  it('plays the transition the presenter plays, and what begins by itself once it is over', async () => {
    const { both, press } = await mountBoth({
      timings: [timing(), through(1000)],
      anims: [[], [effect({ trigger: 'afterPrev' })]],
    })
    await press('next')
    const coming = { hidden: 'a', turn: 'push' }
    expect(both()).toEqual([coming, coming])
    await pass(900)
    expect(both()).toEqual([coming, coming])
    await pass(200)
    const there = { hidden: '', turn: null }
    expect(both()).toEqual([there, there])
  })

  it('ends it with the press that ends it there, and runs it back on a step back', async () => {
    const { both, press, sent } = await mountBoth({ timings: [timing(), through(1000)] })
    await press('next')
    await pass(300)
    await press('next')
    const there = { hidden: '', turn: null }
    expect(both()).toEqual([there, there])
    expect(sent.at(-1)).toMatchObject({ idx: 1, turn: { cut: true } })
    await press('prev')
    const leaving = { hidden: '', turn: 'push back' }
    expect(both()).toEqual([leaving, leaving])
    expect(sent.at(-1)).toMatchObject({ idx: 0, fresh: false, turn: { from: 1, back: true } })
  })

  it('a page is told of only once its own cursor is: no state mixes two pages', async () => {
    const { press, sent } = await mountBoth({
      timings: [timing(), through(500)],
      anims: [[effect()], [effect({ sourceId: 'b' })]],
    })
    await press('next')
    await pass(600)
    sent.length = 0
    await press('next')
    expect(sent.map((s) => s.idx)).toEqual([1])
    expect(sent[0]).toMatchObject({ played: 0, playing: false, fresh: true })
  })

  it('a click there on a trigger object plays its effects in both windows', async () => {
    const button = {
      id: 'n1',
      sourceId: 'button',
      type: 'shape',
      box: { x: 0, y: 0, w: 480, h: 540, rotationDeg: 0 },
    }
    const slides = blankSlides(2).map((s) => ({ ...s, nodes: [button] }) as never)
    const { both, press, sent } = await mountBoth(
      { anims: [[effect({ triggerId: 'button' })]] },
      slides,
    )
    expect(both().map((v) => v.hidden)).toEqual(['a', 'a'])
    await press({ click: { x: 0.25, y: 0.5 } })
    await pass(600)
    expect(both().map((v) => v.hidden)).toEqual(['', ''])
    expect(sent.at(-1)).toMatchObject({ idx: 0, played: 0 })
    // anywhere else a click is a press on
    await press({ click: { x: 0.75, y: 0.5 } })
    expect(sent.at(-1)).toMatchObject({ idx: 1 })
  })
})
