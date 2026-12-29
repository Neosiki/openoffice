// Handwriting that becomes a text box: one that stands where the writing stood, about as large and
// in its color.
import { TEXT_SIZES } from '../../../../../../../../pdf/src/renderer/ink/ink-prefs'
import type { Rgb } from '../../draw/drawGeometry'
import type { WrittenLine } from './writtenLines'

export interface TypedLook {
  /** Top left corner, page view units */
  readonly at: [number, number]
  readonly fontSize: number
  readonly color: Rgb
}

/** The likeliest reading of each line; one that cannot be read leaves its line empty. */
export const typedText = (readings: readonly (readonly string[])[]): string =>
  readings.map(([first]) => first ?? '').join('\n')

/** Null without any writing. */
export function typedLook(lines: readonly WrittenLine[]): TypedLook | null {
  if (lines.length === 0) return null
  const letters = lines.map(({ letter }) => letter).sort((a, b) => a - b)
  const letter = letters[Math.floor(letters.length / 2)]!
  const off = (size: number) => Math.abs(size - letter)
  const fontSize = TEXT_SIZES.reduce<number>((best, s) => (off(s) < off(best) ? s : best), 8)

  // The color most of it was written in.
  const strokes = new Map<string, { color: Rgb; count: number }>()
  for (const { color } of lines.flatMap(({ items }) => items)) {
    const seen = strokes.get(color.join())
    if (seen) seen.count++
    else strokes.set(color.join(), { color, count: 1 })
  }
  const most = [...strokes.values()].reduce((a, b) => (b.count > a.count ? b : a))
  return {
    at: [Math.min(...lines.map(({ at }) => at[0])), Math.min(...lines.map(({ at }) => at[1]))],
    fontSize,
    color: [...most.color],
  }
}
