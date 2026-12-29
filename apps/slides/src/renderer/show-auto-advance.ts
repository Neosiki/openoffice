/**
 * Set Up Slide Show: how the show advances on its own.
 *
 * What PowerPoint knows of is in the file (<p:showPr>). The same time for every slide is this
 * app's own: it holds for the open document only and is never written into the .pptx.
 *
 * A slide stays up for its time as PowerPoint counts it: from the end of the transition into it,
 * its effects included. The click steps are played for the presenter, the time left over shared
 * out evenly before each of them and after the last one. Effects that take longer than that hold
 * the slide until they are done. While the show is held (blank screen, menu, paused timer) the
 * slide's time stands still.
 */
import { useEffect, useRef } from 'react'
import type { DeckShowSetup } from '../shared/ipc'

export interface ShowSetup extends DeckShowSetup {
  /** Every slide for this many seconds, whatever its saved timing; null leaves it to `useTimings` */
  everySec: number | null
}

export const SHOW_INTERVAL_MIN_SEC = 1
export const SHOW_INTERVAL_MAX_SEC = 3600

/** What a deck that says nothing about its show plays by: the timings its slides have. */
export const DEFAULT_SHOW_SETUP: ShowSetup = {
  useTimings: true,
  loop: false,
  showNarration: true,
  showAnimation: true,
  range: null,
  customShow: null,
  type: 'speaker',
  penColor: null,
  laserColor: null,
  mediaControls: true,
  everySec: null,
}

/** The setup a show runs by: what the file says of it, and the time chosen for this session. */
export function showSetupOf(
  file: DeckShowSetup | null | undefined,
  everySec: number | null = null,
): ShowSetup {
  return { ...DEFAULT_SHOW_SETUP, ...file, everySec }
}

/** Floor for a slide on screen: a deck of zero timings in a loop must not spin the renderer */
export const MIN_SLIDE_MS = 50

/** Whole seconds in the allowed range, or null when the text is not one */
export function parseIntervalSec(text: string): number | null {
  const s = text.trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return n >= SHOW_INTERVAL_MIN_SEC && n <= SHOW_INTERVAL_MAX_SEC ? n : null
}

/**
 * How long a slide stays up before the show moves on by itself, or null when this slide
 * waits for the presenter (advancing by hand, or no saved timing on the slide). A kiosk show
 * has no one to press on, so it goes by the timings whatever the file says of them.
 */
export function slideAutoMs(setup: ShowSetup, savedMs: number | null | undefined): number | null {
  if (setup.everySec != null) {
    const sec = Math.min(
      SHOW_INTERVAL_MAX_SEC,
      Math.max(SHOW_INTERVAL_MIN_SEC, Math.round(setup.everySec)),
    )
    return Number.isFinite(sec) ? sec * 1000 : null
  }
  if (setup.useTimings || setup.type === 'kiosk') {
    return savedMs == null || !Number.isFinite(savedMs) || savedMs < 0 ? null : savedMs
  }
  return null
}

export interface AutoAdvanceInput {
  /** slideAutoMs for the current slide */
  slideMs: number | null
  /** How long the slide has been up: since the transition into it ended, holds left out */
  shownMs: number
  /** A transition into the slide, a blank screen, menu, slide grid, paused timer, not yet revealed */
  held: boolean
  /** The end-of-show screen is up */
  ended: boolean
  /** An animation step is running */
  playing: boolean
  /** How long each step still waiting on this slide plays */
  stepsMs: readonly number[]
}

export type AutoAdvancePlan = { kind: 'step' | 'turn'; delayMs: number } | null

/** What the timer should do next for the current show state */
export function planAutoAdvance(s: AutoAdvanceInput): AutoAdvancePlan {
  if (s.slideMs == null || s.held || s.ended || s.playing) return null
  const waits = s.stepsMs.length + 1
  const spareMs = s.slideMs - s.shownMs - s.stepsMs.reduce((a, b) => a + b, 0)
  const delayMs = Math.max(0, spareMs / waits)
  if (waits > 1) return { kind: 'step', delayMs }
  return { kind: 'turn', delayMs: Math.max(delayMs, MIN_SLIDE_MS - s.shownMs) }
}

export interface TimerApi {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const windowTimers: TimerApi = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof globalThis.setTimeout>),
}

/** Arm one timer for the plan; returns the disarm function (no-op for a null plan) */
export function armAutoAdvance(
  plan: AutoAdvancePlan,
  fire: (kind: 'step' | 'turn') => void,
  timers: TimerApi = windowTimers,
): () => void {
  if (!plan) return () => {}
  const h = timers.setTimeout(() => fire(plan.kind), plan.delayMs)
  return () => timers.clearTimeout(h)
}

/**
 * The time a slide has been up. It runs from the first moment the slide is not held and
 * stands still over every hold after that; another slide (or the same one come to again,
 * `key`) starts at nothing.
 */
export class SlideClock {
  private key: string | null = null
  private ms = 0
  private since: number | null = null

  at(key: string, held: boolean, now: number): number {
    if (key !== this.key) {
      this.key = key
      this.ms = 0
      this.since = null
    }
    if (this.since != null) {
      this.ms += now - this.since
      this.since = now
    }
    if (held) this.since = null
    else this.since ??= now
    return this.ms
  }
}

/**
 * Keep one timer armed for the slide. `slideKey` changes whenever a slide's time starts
 * over: on every page turn, and on a step back within the slide.
 */
export function useAutoAdvance(
  s: Omit<AutoAdvanceInput, 'shownMs'>,
  slideKey: string,
  fire: (kind: 'step' | 'turn') => void,
): void {
  const fireRef = useRef(fire)
  fireRef.current = fire
  const clockRef = useRef<SlideClock>(null)
  clockRef.current ??= new SlideClock()
  const { slideMs, held, ended, playing } = s
  const stepsKey = s.stepsMs.join()
  useEffect(() => {
    const shownMs = clockRef.current!.at(slideKey, held || ended, performance.now())
    const stepsMs = stepsKey ? stepsKey.split(',').map(Number) : []
    const plan = planAutoAdvance({ slideMs, shownMs, held, ended, playing, stepsMs })
    return armAutoAdvance(plan, (k) => fireRef.current(k))
  }, [slideMs, held, ended, playing, stepsKey, slideKey])
}
