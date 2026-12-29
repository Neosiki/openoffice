/** Slide Show > Record: the show with the microphone open, and what it hands over at its end. */
import { act } from 'react'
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

import type { NarrationTake } from '../src/renderer/narration/use-recording'
import { SlideShowView } from '../src/renderer/components/SlideShowView'
import { DEFAULT_SHOW_SETUP } from '../src/renderer/show-auto-advance'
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

class FakeRecorder extends EventTarget {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  start() {
    this.state = 'recording'
  }
  pause() {
    this.state = 'paused'
  }
  resume() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['said']) })
    this.dispatchEvent(new Event('stop'))
  }
}

const stopTrack = vi.fn()
const microphoneDone = vi.fn()
const onRecordDone = vi.fn()
const onExit = vi.fn()
const bar = () => document.querySelector('.ss-record')
const counter = () => document.querySelector('.ss-counter')?.textContent

async function record(allowed = true) {
  stubShowApi(
    // slides that would go on by themselves, and a deck set to loop
    { timings: [timing({ advanceMs: 100 }), timing({ advanceMs: 100 })] },
    { microphoneAccess: async () => allowed, microphoneDone },
  )
  await mountView(SlideShowView, {
    slides: blankSlides(2),
    images: new Map(),
    startAt: 0,
    setup: { ...DEFAULT_SHOW_SETUP, loop: true, type: 'kiosk' as const },
    recordMode: true,
    onRecordDone,
    onExit,
  })
  await pass(200)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) },
  })
})
afterEach(() => {
  unmountViews()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('recording a show', () => {
  it('goes by hand whatever the deck says, and hands over where each slide begins', async () => {
    await record()
    await pass(1000)
    expect(counter()).toBe('1 / 2')
    press('ArrowRight')
    await pass(500)
    expect(counter()).toBe('2 / 2')
    press('Escape')
    await pass(50)
    expect(onRecordDone).toHaveBeenCalledTimes(1)
    const take = (await onRecordDone.mock.calls[0]![0]) as NarrationTake
    expect(take.marks.map((m) => m.slideIndex)).toEqual([0, 1])
    expect(take.marks[1]!.atMs).toBeGreaterThan(900)
    expect(take.endMs - take.marks[1]!.atMs).toBeGreaterThan(400)
    expect(onExit).toHaveBeenCalled()
    expect(stopTrack).toHaveBeenCalled()
    expect(microphoneDone).toHaveBeenCalled()
  })

  it('leaves a pause out of the recorded time', async () => {
    await record()
    await pass(1000)
    const pause = () => act(() => document.querySelector<HTMLElement>('.ss-record-btn')!.click())
    pause()
    await pass(3000)
    pause()
    await pass(200)
    press('Escape')
    await pass(50)
    const take = (await onRecordDone.mock.calls[0]![0]) as NarrationTake
    expect(take.endMs).toBeLessThan(2000)
  })

  it('says so where there is no microphone to open, and keeps nothing', async () => {
    await record(false)
    expect(bar()?.className).toContain('ss-record-failed')
    press('Escape')
    await pass(50)
    expect(await onRecordDone.mock.calls[0]![0]).toBeNull()
  })
})
