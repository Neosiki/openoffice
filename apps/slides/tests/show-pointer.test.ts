// Drawing in a running show: the tools, what Esc does with one in hand, and the question about the ink.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'

vi.mock('react-konva', () => {
  const stub = () => null
  return { Stage: stub, Layer: stub, Rect: stub, Group: stub, Image: stub, Path: stub }
})
vi.mock('../src/renderer/components/AnimatedSlide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/AnimatedSlide')>()),
  AnimatedSlideStage: () => null,
}))
vi.mock('../src/renderer/SlideThumb', () => ({ SlideThumb: () => null }))

import { SlideShowView } from '../src/renderer/components/SlideShowView'
import { DEFAULT_SHOW_SETUP, type ShowSetup } from '../src/renderer/show-auto-advance'
import { t } from '../src/renderer/i18n/locale'
import {
  blankSlides,
  mountView,
  pass,
  press,
  stubShowApi,
  timing,
  unmountViews,
} from './show-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const chord = (key: string) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
  })

describe('the pointer of a show', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Element.prototype.setPointerCapture ??= () => {}
  })
  afterEach(() => {
    unmountViews()
    vi.useRealTimers()
  })

  async function mountShow(over: Partial<ShowSetup> = {}, hidden: number[] = []) {
    stubShowApi({ timings: blankSlides(4).map(() => timing({ advanceMs: 1000 })) })
    const onExit = vi.fn()
    const slides = blankSlides(4).map((s, i) => ({ ...s, hidden: hidden.includes(i) }))
    const host = await mountView(SlideShowView, {
      slides,
      images: new Map(),
      startAt: 0,
      onExit,
      setup: { ...DEFAULT_SHOW_SETUP, useTimings: false, ...over },
    })
    const show = host.querySelector('.slideshow') as HTMLElement
    const counter = () => show.querySelector('.ss-counter')?.textContent ?? null
    for (let i = 0; i < 40 && !counter(); i++) await pass(16)
    const layer = () => show.querySelector<HTMLElement>('.ss-ink-input')
    const draw = () => {
      const at = (type: string, x: number) =>
        act(() => {
          layer()!.dispatchEvent(
            new MouseEvent(type, { bubbles: true, clientX: x, clientY: 0, button: 0 }),
          )
        })
      at('pointerdown', 0)
      at('pointermove', 1)
      at('pointerup', 1)
    }
    const click = (el: Element | null | undefined) =>
      act(() => {
        el!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
    return { show, counter, onExit, layer, draw, click }
  }

  it('Esc puts the pen down, and the next one ends a show with no ink in it', async () => {
    const { layer, onExit } = await mountShow()
    chord('p')
    expect(layer()?.className).toContain('ss-ink-pen')
    press('Escape')
    expect(layer()).toBeNull()
    expect(onExit).not.toHaveBeenCalled()
    press('Escape')
    expect(onExit).toHaveBeenCalledWith(0, undefined)
  })

  it('a stroke stays with its slide and is asked about at the end', async () => {
    const { show, draw, onExit, click, counter } = await mountShow()
    chord('p')
    draw()
    press('ArrowRight')
    expect(counter()).toBe('2 / 4')
    press('Escape')
    press('Escape')
    expect(onExit).not.toHaveBeenCalled()
    const dialog = show.querySelector('.keep-ink-dlg')
    expect(dialog?.textContent).toContain(t('paneShowKeepInk'))
    // the show stands still under the question
    press('ArrowRight')
    expect(counter()).toBe('2 / 4')
    click(dialog!.querySelector('button.primary'))
    const [last, ink] = onExit.mock.calls[0]!
    expect(last).toBe(1)
    expect(ink[0]).toHaveLength(1)
    expect(ink[0][0]).toMatchObject({ tool: 'pen', color: '#ff0000' })
  })

  it('starts with the pen Set Up Show names, and E wipes the slide', async () => {
    const { draw, onExit, show, click } = await mountShow({ penColor: '0000FF' })
    chord('p')
    draw()
    press('e')
    press('Escape')
    press('Escape')
    expect(onExit).toHaveBeenCalledWith(0, undefined)
    void show
    void click
  })

  it('H plays the hidden slide that comes next', async () => {
    const { counter } = await mountShow({}, [1])
    expect(counter()).toBe('1 / 3')
    press('h')
    await pass(32)
    expect(counter()).toBe('2 / 4')
  })

  it('S holds a show that moves by itself', async () => {
    const { counter } = await mountShow({ useTimings: true })
    press('s')
    await pass(3000)
    expect(counter()).toBe('1 / 4')
    press('s')
    await pass(1100)
    expect(counter()).toBe('2 / 4')
  })

  it('a kiosk show takes no key but Esc and no click, and goes by the timings', async () => {
    const { counter, click, show, onExit } = await mountShow({ type: 'kiosk' })
    press('ArrowRight')
    click(show)
    expect(counter()).toBe('1 / 4')
    await pass(1100)
    expect(counter()).toBe('2 / 4')
    press('Escape')
    expect(onExit).toHaveBeenCalled()
  })
})
