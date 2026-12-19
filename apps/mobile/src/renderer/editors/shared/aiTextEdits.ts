// Taking back what one AI run did to a text document without taking what the person
// typed since. Each edit of the run is kept as the text before and after it; going
// back walks them from the last one, and each step moves only the part that edit changed.

import type { AiChangeLine } from '@genoffice/ui'

/** How far two texts are the same from the start and, after that, from the end. */
function sameEnds(a: string, b: string): { start: number; end: number } {
  const max = Math.min(a.length, b.length)
  let start = 0
  while (start < max && a[start] === b[start]) start += 1
  let end = 0
  while (end < max - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1
  return { start, end }
}

/** The only place `part` is at in `text`, or -1 when it is at none or at more than one. */
function onlyAt(text: string, part: string): number {
  const at = text.indexOf(part)
  return at >= 0 && text.indexOf(part, at + 1) < 0 ? at : -1
}

/** Characters around the edited part that help tell it from the same words elsewhere. */
const CONTEXTS = [64, 24, 8, 4, 0] as const

/**
 * Where the part [from, to) of `after` is in `now`, when `now` was changed on both sides of it:
 * looked up by its text and what is around it, which must be there once in both texts.
 */
function findMoved(after: string, from: number, to: number, now: string): number | null {
  for (const left of CONTEXTS) {
    for (const right of CONTEXTS) {
      const start = Math.max(0, from - left)
      const part = after.slice(start, Math.min(after.length, to + right))
      // a deletion leaves no text of its own: what is around it has to be enough to go by
      if (part.length === 0 || (from === to && part.length < 8)) continue
      if (onlyAt(after, part) < 0) continue
      const at = onlyAt(now, part)
      if (at >= 0) return at + (from - start)
    }
  }
  return null
}

/**
 * `now` without the edit that turned `before` into `after`. What was changed in `now`
 * since that edit stays. Null when the edited part itself was changed: the two cannot
 * be told apart.
 */
export function withoutEdit(before: string, after: string, now: string): string | null {
  if (now === after || now === before) return before
  const edit = sameEnds(before, after)
  const later = sameEnds(after, now)
  const editEnd = after.length - edit.end
  let at: number | null
  if (after.length - later.end <= edit.start) at = edit.start + now.length - after.length
  else if (later.start >= editEnd) at = edit.start
  else at = findMoved(after, edit.start, editEnd, now)
  if (at === null) return null
  return (
    now.slice(0, at) +
    before.slice(edit.start, before.length - edit.end) +
    now.slice(at + editEnd - edit.start)
  )
}

/** The place a text has after `before` became `after`, or null when it was changed itself. */
function movedPlace(
  before: string,
  after: string,
  place: { start: number; end: number },
): { start: number; end: number } | null {
  if (before === after) return place
  const edit = sameEnds(before, after)
  if (place.end <= edit.start) return place
  const moved = after.length - before.length
  if (place.start >= before.length - edit.end) {
    return { start: place.start + moved, end: place.end + moved }
  }
  const at = findMoved(before, place.start, place.end, after)
  return at === null ? null : { start: at, end: at + place.end - place.start }
}

const LINE_MAX = 60

const oneLine = (text: string): string => {
  // the bars of a table row separate its cells; on one line a dot does that better
  const line = text
    .replace(/(\s*\|\s*)+/g, ' · ')
    .replace(/\s+/g, ' ')
    .replace(/^[ ·]+|[ ·]+$/g, '')
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line
}

/** The words around [from, to): an edit inside a word reads as the whole word. */
function wholeWords(text: string, from: number, to: number): { start: number; end: number } {
  while (from > 0 && /\S/.test(text[from - 1]!) && /\S/.test(text[from] ?? ' ')) from -= 1
  while (to < text.length && /\S/.test(text[to]!) && /\S/.test(text[to - 1] ?? ' ')) to += 1
  return { start: from, end: to }
}

function wordsIn(text: string, from: number, to: number): string {
  const { start, end } = wholeWords(text, from, to)
  return oneLine(text.slice(start, end))
}

export interface AiTextEdits {
  /** The run's edits as lines of its change card, in the order they were made. */
  lines(): AiChangeLine[]
  /** Where the edit of that line is in `now`; null when it was changed since or took text away. */
  placeOf(index: number, now: string): { start: number; end: number } | null
  /** One edit of the run: the document's text before and after it. */
  add(before: string, after: string): void
  /** `now` without any edit of the run, or null when they cannot all be taken out. */
  without(now: string): string | null
}

export function createAiTextEdits(): AiTextEdits {
  const edits: Array<{ before: string; after: string }> = []
  return {
    lines: () =>
      edits.map(({ before, after }) => {
        const edit = sameEnds(before, after)
        const from = wordsIn(before, edit.start, before.length - edit.end)
        const to = wordsIn(after, edit.start, after.length - edit.end)
        if (!from) return { kind: 'insert', to, showable: true }
        if (!to) return { kind: 'delete', from, showable: true }
        return { kind: 'replace', from, to, showable: true }
      }),
    placeOf(index, now) {
      const edit = edits[index]
      if (!edit) return null
      const { start, end } = sameEnds(edit.before, edit.after)
      let place: { start: number; end: number } | null = { start, end: edit.after.length - end }
      for (const later of edits.slice(index + 1)) {
        place = place && movedPlace(later.before, later.after, place)
      }
      place = place && movedPlace(edits[edits.length - 1]!.after, now, place)
      return place && wholeWords(now, place.start, place.end)
    },
    add(before, after) {
      if (before !== after) edits.push({ before, after })
    },
    without(now) {
      let text: string | null = now
      for (let i = edits.length - 1; i >= 0 && text !== null; i -= 1) {
        text = withoutEdit(edits[i]!.before, edits[i]!.after, text)
      }
      return text
    },
  }
}
