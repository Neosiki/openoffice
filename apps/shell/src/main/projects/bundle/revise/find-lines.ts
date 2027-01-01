/** Looks through the lines of a document for words, for an AI that reads only a part of it */
import type { ViewLine } from './types'

/** Lines shown before and after one that was looked for */
const AROUND = 2

const plain = (text: string): string =>
  text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()

export interface FoundLines {
  /** The lines that hold the words, with the ones around them */
  lines: ViewLine[]
  /** The numbers of those that hold them */
  hits: number[]
}

/** The words as they stand, or else all of them in any order */
export function findLines(lines: readonly ViewLine[], find: string): FoundLines {
  const wanted = plain(find)
  const words = wanted.split(' ')
  const texts = lines.map(({ text, formula }) => plain(`${text} ${formula ?? ''}`))
  const having = (holds: (text: string) => boolean) => lines.filter((_line, n) => holds(texts[n]!))
  const together = having((text) => text.includes(wanted))
  const found =
    together.length > 0 ? together : having((text) => words.every((word) => text.includes(word)))
  const hits = found.map(({ at }) => at)
  const near = new Set(
    hits.flatMap((at) => Array.from({ length: 2 * AROUND + 1 }, (_, n) => at - AROUND + n)),
  )
  return { lines: lines.filter(({ at }) => near.has(at)), hits }
}
