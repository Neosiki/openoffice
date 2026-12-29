/** What the tests of a running show share: a bridge that answers at once, and slides with nothing on them. */
import { act, createElement, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { AnimationItem, ShowTiming } from '../src/shared/ipc'

export const timing = (patch: Partial<ShowTiming> = {}): ShowTiming => ({
  advanceMs: null,
  advanceOnClick: true,
  transition: { kind: 'none', variant: null, durationMs: null },
  ...patch,
})

/** A slide entered through a transition of that length */
export const through = (durationMs: number, patch: Partial<ShowTiming> = {}): ShowTiming =>
  timing({ transition: { kind: 'push', variant: 'fromLeft', durationMs }, ...patch })

export const effect = (patch: Partial<AnimationItem> = {}): AnimationItem => ({
  sourceId: 'a',
  targetName: 'a',
  effect: 'fade',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
  ...patch,
})

export const blankSlides = (count: number): RenderSlide[] =>
  Array.from(
    { length: count },
    () => ({ widthPx: 960, heightPx: 540, nodes: [], hidden: false }) as unknown as RenderSlide,
  )

export interface ShowDeck {
  timings?: ShowTiming[]
  /** The effects of each slide */
  anims?: AnimationItem[][]
}

/** Stands in for the main process; `more` are the calls a test looks at itself. */
export function stubShowApi({ timings = [], anims = [] }: ShowDeck, more: object = {}): void {
  const none = () => Promise.resolve([])
  ;(window as unknown as { slidesApi: unknown }).slidesApi = {
    getShowTimings: () => Promise.resolve(timings),
    getShowSetup: () => Promise.resolve(null),
    getAnimations: (i: number) => Promise.resolve(anims[i] ?? []),
    getShapeKeys: none,
    getSlideLinks: none,
    getRunLinks: none,
    getSlideActions: none,
    getActionSoundUrl: () => Promise.resolve(null),
    getMediaData: () => Promise.resolve(null),
    getTransitionSoundUrl: () => Promise.resolve(null),
    setShowFullScreen: () => Promise.resolve(),
    ...more,
  }
}

const mounted: Array<{ root: Root; host: HTMLElement }> = []

export async function mountView<P extends object>(
  view: ComponentType<P>,
  props: P,
): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  await act(async () => root.render(createElement(view, props)))
  return host
}

/** Lets `ms` of the fake clock go by, a frame at a time: React takes in what one frame did before the next. */
export async function pass(ms: number): Promise<void> {
  const frame = ms > 5000 ? 100 : 16
  for (let left = ms; left > 0; left -= frame) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(frame, left))
    })
  }
}

export function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

export function unmountViews(): void {
  for (const { root, host } of mounted.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
}
