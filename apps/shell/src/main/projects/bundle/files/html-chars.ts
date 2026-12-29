/**
 * The characters of HTML text as they are written: which stretch of the source each one
 * comes from, and how new ones are written among them.
 */
import { parseFragment } from 'parse5'
import { located, type LocatedText } from './located'
import type { Splice } from './text-file'
import type { CharChange } from './xml-text'

const REFERENCE = /&(?:#[xX][0-9a-fA-F]+|#\d+|[0-9A-Za-z]{1,40});?/y
const SPECIAL = /[&\r]/g

const known = new Map<string, { length: number; text: string }>()
const MAX_KNOWN = 5000

const read = (raw: string): string => {
  const [node] = parseFragment(raw).childNodes
  return node && 'value' in node ? node.value : ''
}

/** What the `&` at a position stands for, and how many characters writing that takes */
function reference(raw: string, at: number): { length: number; text: string } {
  REFERENCE.lastIndex = at
  const written = REFERENCE.exec(raw)?.[0]
  if (!written) return { length: 1, text: '&' }
  let found = known.get(written)
  if (!found) {
    const whole = read(written)
    found = { length: 1, text: '&' }
    // an old name counts without its semicolon, and with other letters right after it
    for (let length = 3; length <= written.length && whole !== written; length++) {
      const name = written.slice(0, length)
      const text = read(name)
      if (text === name || text + written.slice(length) !== whole) continue
      found = { length, text }
      break
    }
    if (known.size >= MAX_KNOWN) known.clear()
    known.set(written, found)
  }
  return found
}

/** What a stretch of a page's source reads as, outside of tags */
export const locate = (raw: string): LocatedText =>
  located(raw, SPECIAL, (source, at) =>
    source[at] === '\r'
      ? { length: source[at + 1] === '\n' ? 2 : 1, text: '\n' }
      : reference(source, at),
  )

const written = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\u00a0', '&nbsp;')

/** The splices that change these characters of what the source reads as from `start` to `end` */
export function changesIn(
  source: string,
  start: number,
  end: number,
  changes: readonly CharChange[],
): Splice[] {
  const { at } = locate(source.slice(start, end))
  return changes.map(({ from, to, text }) => ({
    start: start + at(from),
    end: start + at(to),
    text: written(text),
  }))
}
