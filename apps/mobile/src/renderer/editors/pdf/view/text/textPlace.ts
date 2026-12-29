// Between a place in a text of the page and a point of the screen.

/** The letters of a drawn text without its footnote numbers, which are not in the text itself. */
function lettersOf(run: Element): Text[] {
  const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest('[data-note-number]')) out.push(node as Text)
  }
  return out
}

/** The box of the letter at `offset` of the text `key`, in the window; null while it is not drawn. */
export function textPlaceBox(section: Element, key: string, offset: number): DOMRect | null {
  const run = section.querySelector(`[data-text="${key}"]`)
  if (!run) return null
  let left = offset
  for (const node of lettersOf(run)) {
    if (left < node.length) {
      const range = document.createRange()
      range.setStart(node, left)
      range.setEnd(node, left + 1)
      return range.getBoundingClientRect?.() ?? run.getBoundingClientRect()
    }
    left -= node.length
  }
  return run.getBoundingClientRect()
}

export const textPlaceTop = (section: Element, key: string, offset: number): number | null =>
  textPlaceBox(section, key, offset)?.top ?? null

/** The boxes of `start`..`end` of the text `key` in the window, one for each line it is on. */
export function textPlaceRects(
  section: Element,
  key: string,
  start: number,
  end: number,
): DOMRect[] {
  const run = section.querySelector(`[data-text="${key}"]`)
  if (!run) return []
  const out: DOMRect[] = []
  let at = 0
  for (const node of lettersOf(run)) {
    const from = Math.max(start - at, 0)
    const to = Math.min(end - at, node.length)
    if (from < to) {
      const range = document.createRange()
      range.setStart(node, from)
      range.setEnd(node, to)
      out.push(...(range.getClientRects?.() ?? []))
    }
    at += node.length
  }
  return out
}
