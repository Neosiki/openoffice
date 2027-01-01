/** Comparing the lines of a changed file with what they were to become */
import type { Parts, PieceChanges } from '../parts'
import { hasText } from '../unit-list'
import type { Piece, UnitSource } from '../units'
import type { CharChange } from '../xml-text'
import { isAfter, type FileLines, type Spot } from './xml-lines'

/** A paragraph that was not there, or was empty */
export interface NewLine {
  spot: Spot
  text: string
}

/** What of the text goes with the lines, for a preview that repeats it */
export function changesWith(removed: readonly UnitSource[], changes: PieceChanges): PieceChanges {
  const all = new Map<Piece, readonly CharChange[]>(changes)
  for (const { runs } of removed) {
    for (const run of runs) {
      if ('part' in run) all.set(run, [{ from: 0, to: run.text.length, text: '' }])
    }
  }
  return all
}

const keyOf = ({ unit }: UnitSource, text = unit.text) =>
  JSON.stringify([unit.where, unit.manual ?? null, text])

/**
 * Throws unless the lines read as they did, apart from those that were to change, go or
 * come. Text that is in no line (the name of a field) can only go, and only with a line.
 */
export function checkLines(
  was: FileLines<Parts>,
  now: FileLines<Parts>,
  texts: ReadonlyMap<UnitSource, string>,
  added: readonly NewLine[],
  { isRemoved, takesOut }: { isRemoved(source: UnitSource): boolean; takesOut: boolean },
): void {
  const placed = ({ units, sources }: FileLines<Parts>) =>
    sources.flatMap((source) => units.get(source.unit.id) ?? [])
  const wanted: { key?: string; text: string }[] = []
  // in reading order, and a table inside a new line's neighbour before it
  const news = added
    .filter(({ text }) => hasText(text))
    .map((line, n) => ({ ...line, n }))
    .sort((a, b) => (isAfter(a.spot, b.spot) ? 1 : isAfter(b.spot, a.spot) ? -1 : a.n - b.n))
  let next = 0
  const addUntil = (spot?: Spot) => {
    while (next < news.length && (!spot || isAfter(spot, news[next]!.spot))) {
      wanted.push({ text: news[next++]!.text })
    }
  }
  for (const { source, spot } of placed(was)) {
    addUntil(spot)
    if (isRemoved(source)) continue
    const text = texts.get(source) ?? source.unit.text
    if (hasText(text)) wanted.push({ key: keyOf(source, text), text })
  }
  addUntil()
  const found = placed(now)
  const isAsWanted =
    found.length === wanted.length &&
    found.every(({ source }, n) => {
      const { key, text } = wanted[n]!
      return key === undefined ? source.unit.text === text : keyOf(source) === key
    })
  if (!isAsWanted) throw new Error('the new file does not read as wanted')

  const others = ({ units, sources }: FileLines<Parts>) =>
    sources.filter(({ unit }) => !units.has(unit.id))
  const left = others(now).map((source) => keyOf(source))
  let at = 0
  let gone = 0
  for (const source of others(was)) {
    const text = texts.get(source) ?? source.unit.text
    if (!hasText(text)) continue
    if (left[at] === keyOf(source, text)) at++
    else gone++
  }
  if (at !== left.length || (gone > 0 && !takesOut)) {
    throw new Error('other text of the new file changed')
  }
}
