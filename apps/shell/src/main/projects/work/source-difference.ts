import { gapsBetween } from '../bundle/changed-order'

/** What is different between two readings of a file, in words for a model */

/** So much of it goes into the instructions of a run, over the lines of one file (tunable) */
const MOST_CHARS = 12_000
const LINE_CHARS = 600

/** What stands where the app withholds a text from an AI */
const WITHHELD = /\{\{[^{}\n]+\}\}/

const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

/** Without what one version of a reader puts between the words and another does not */
export const plainText = (text: string): string => linesOf(text).join('\n')

const cut = (line: string): string =>
  line.length <= LINE_CHARS ? line : `${line.slice(0, LINE_CHARS)}...`

/**
 * Lines that went behind `-`, lines that came behind `+`. When the file withholds something now,
 * nobody can say whether a line that went held just that, so only what came is told. `isCut`:
 * `was` ends in the middle, and what stands behind that is no change.
 */
export function differenceOf(was: string, now: string, isCut = false): string {
  const [old, lines] = [linesOf(was), linesOf(now)]
  const hides = WITHHELD.test(now)
  const gaps = gapsBetween(old, lines)
  if (isCut && gaps.at(-1)?.was.to === old.length) gaps.pop()
  const all = gaps.flatMap((gap) => [
    ...(hides ? [] : old.slice(gap.was.from, gap.was.to).map((line) => `- ${cut(line)}`)),
    ...lines.slice(gap.now.from, gap.now.to).map((line) => `+ ${cut(line)}`),
  ])
  const told: string[] = []
  let left = MOST_CHARS
  for (const line of all) {
    left -= line.length + 1
    if (left < 0) break
    told.push(line)
  }
  const more = all.length - told.length
  if (more > 0) told.push(`(${more} more lines are different. Read the file for them.)`)
  if (hides) told.push('(Lines that went are not shown. Read the file for what it says now.)')
  return told.join('\n')
}
