// How large the letters of the text without the pages are, remembered on the device.
import { useSyncExternalStore } from 'react'

export const TEXT_SIZE_KEY = 'ieum.mobile.pdf.textSize'

/** Shares of the usual reading size, which itself follows the text size of the system. */
export const TEXT_SIZES = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2] as const
const USUAL = 2

function load(): number {
  try {
    const at = TEXT_SIZES.indexOf(Number(window.localStorage.getItem(TEXT_SIZE_KEY)) as 1)
    return at < 0 ? USUAL : at
  } catch {
    return USUAL
  }
}

let step: number | null = null
const listeners = new Set<() => void>()

/** The place in `TEXT_SIZES`. */
export const getTextSizeStep = (): number => (step ??= load())

export function setTextSizeStep(next: number): void {
  const to = Math.min(TEXT_SIZES.length - 1, Math.max(0, Math.round(next)))
  if (to === getTextSizeStep()) return
  step = to
  try {
    window.localStorage.setItem(TEXT_SIZE_KEY, String(TEXT_SIZES[to]))
  } catch {
    // not remembered: the usual size next time
  }
  for (const listener of [...listeners]) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useTextSizeStep = (): number => useSyncExternalStore(subscribe, getTextSizeStep)

/** Tests only: reads the device again. */
export function forgetTextSizeForTest(): void {
  step = null
}
