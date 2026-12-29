// Action Settings while a show runs: a click, the pointer passing over, and a custom show that comes back.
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

import type { RenderSlide } from '@genoffice/pptx-render'
import type { SlideActions } from '../src/shared/ipc'
import { SlideShowView } from '../src/renderer/components/SlideShowView'
import { blankSlides, mountView, pass, press, stubShowApi, unmountViews } from './show-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** an object over the left half of the slide */
const left = { type: 'shape', sourceId: 'a', box: { x: 0, y: 0, w: 480, h: 540 } }

describe('actions in a running show', () => {
  const boxOf = Element.prototype.getBoundingClientRect
  beforeEach(() => {
    vi.useFakeTimers()
    Element.prototype.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540, x: 0, y: 0 }) as DOMRect
  })
  afterEach(() => {
    unmountViews()
    Element.prototype.getBoundingClientRect = boxOf
    vi.useRealTimers()
  })

  async function mountShow(actions: SlideActions, more: object = {}) {
    stubShowApi(
      {},
      { getSlideActions: (i: number) => Promise.resolve(i === 0 ? [actions] : []), ...more },
    )
    const slides = blankSlides(4).map((s, i) =>
      i === 0 ? ({ ...s, nodes: [left] } as unknown as RenderSlide) : s,
    )
    const onExit = vi.fn()
    const host = await mountView(SlideShowView, {
      slides,
      images: new Map(),
      startAt: 0,
      onExit,
      customShows: [{ id: '7', name: 'Short', slideIndices: [3, 2] }],
    })
    const show = host.querySelector('.slideshow') as HTMLElement
    const counter = () => show.querySelector('.ss-counter')?.textContent ?? null
    for (let i = 0; i < 40 && !counter(); i++) await pass(16)
    const mouse = async (type: string, x: number) => {
      act(() => {
        show
          .querySelector('.ss-frame > div')!
          .dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 }))
      })
      await pass(32)
    }
    return { show, counter, mouse, onExit }
  }

  it('a click on the object does what it says, one beside it moves the show on', async () => {
    const { counter, mouse } = await mountShow({
      sourceId: 'a',
      click: { link: { kind: 'action', action: 'lastslide' } },
    })
    await mouse('click', 700)
    expect(counter()).toBe('2 / 4')
    press('ArrowLeft')
    await pass(32)
    await mouse('click', 100)
    expect(counter()).toBe('4 / 4')
  })

  it('a highlight alone keeps the click from turning the page', async () => {
    const { show, counter, mouse } = await mountShow({
      sourceId: 'a',
      click: { link: null, highlight: true },
    })
    await mouse('click', 100)
    expect(counter()).toBe('1 / 4')
    expect(show.querySelector('.ss-action-flash')).not.toBeNull()
    await pass(400)
    expect(show.querySelector('.ss-action-flash')).toBeNull()
  })

  it('the pointer coming onto the object acts once', async () => {
    const { counter, mouse } = await mountShow({
      sourceId: 'a',
      hover: { link: { kind: 'action', action: 'nextslide' } },
    })
    await mouse('mousemove', 700)
    expect(counter()).toBe('1 / 4')
    await mouse('mousemove', 100)
    expect(counter()).toBe('2 / 4')
  })

  it('Show and return plays the custom show and comes back to the slide', async () => {
    const { counter, mouse } = await mountShow({
      sourceId: 'a',
      click: { link: { kind: 'customshow', id: 7, return: true } },
    })
    await mouse('click', 100)
    expect(counter()).toBe('1 / 2')
    press('ArrowRight')
    expect(counter()).toBe('2 / 2')
    press('ArrowRight')
    expect(counter()).toBe('1 / 4')
  })

  it('a link to a file asks the main process, and the show stays where it is', async () => {
    const openActionFile = vi.fn(() => Promise.resolve(true))
    const { counter, mouse } = await mountShow(
      { sourceId: 'a', click: { link: { kind: 'file', target: 'a.docx' } } },
      { openActionFile },
    )
    await mouse('click', 100)
    expect(openActionFile).toHaveBeenCalledWith('a.docx', expect.any(Object))
    expect(counter()).toBe('1 / 4')
  })
})
