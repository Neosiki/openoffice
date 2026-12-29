// Finding a word in handwriting: what the recognizer read, compared without spaces, as it sets them
// where the writer did not. Marks the whole line: where in it the word stands nobody says.
import type { WrittenLine } from './writtenLines'

export interface WritingHit {
  readonly pageIndex: number
  readonly rects: [number, number, number, number][]
  /** What the line says, in the reading the word was found in */
  readonly text: string
}

/** Full and half width are one, as are upper and lower case. */
const plain = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

export function writingHits(
  lines: readonly WrittenLine[],
  readings: (line: WrittenLine) => readonly string[] | undefined,
  query: string,
): WritingHit[] {
  const wanted = plain(query)
  if (wanted === '') return []
  return lines.flatMap((line): WritingHit[] => {
    const text = readings(line)?.find((reading) => plain(reading).includes(wanted))
    return text === undefined ? [] : [{ pageIndex: line.pageIndex, rects: [[...line.rect]], text }]
  })
}

/** Hits in the text of the document and in handwriting, page by page, those of the text first. */
export function byPage<T extends { readonly pageIndex: number }, W extends { pageIndex: number }>(
  inText: readonly T[],
  inWriting: readonly W[],
): (T | W)[] {
  // Sorting keeps the order of equals, and both lists are in the order of the pages.
  return [...inText, ...inWriting].sort((a, b) => a.pageIndex - b.pageIndex)
}
