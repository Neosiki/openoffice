// Taking back what one AI run did to a text document without taking what the person
// typed since. Each edit of the run is kept as the text before and after it; going
// back walks them from the last one, and each step moves only the part that edit changed.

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

export interface AiTextEdits {
  /** One edit of the run: the document's text before and after it. */
  add(before: string, after: string): void
  /** `now` without any edit of the run, or null when they cannot all be taken out. */
  without(now: string): string | null
}

export function createAiTextEdits(): AiTextEdits {
  const edits: Array<{ before: string; after: string }> = []
  return {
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
