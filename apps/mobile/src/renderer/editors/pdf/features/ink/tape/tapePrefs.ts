// The color [Tape] lays, remembered on this device.
import type { Rgb } from '../../draw/drawGeometry'
import { TAPE_COLORS } from './tapeModel'

/** localStorage key of the tape color: its place in `TAPE_COLORS`. */
export const TAPE_COLOR_KEY = 'ieum-mobile-pdf-tape-color'

export function loadTapeColor(): Rgb {
  try {
    const stored = window.localStorage.getItem(TAPE_COLOR_KEY)
    return (stored !== null && TAPE_COLORS[Number(stored)]) || TAPE_COLORS[0]!
  } catch {
    return TAPE_COLORS[0]!
  }
}

export function saveTapeColor(color: Rgb): void {
  try {
    window.localStorage.setItem(TAPE_COLOR_KEY, String(TAPE_COLORS.indexOf(color)))
  } catch {
    // not remembered: the next start uses the first color
  }
}
