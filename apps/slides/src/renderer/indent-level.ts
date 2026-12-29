/**
 * Tab / Shift+Tab in the text edit overlay (PowerPoint): every paragraph the selection touches
 * moves one list level in or out. The level is written on commit, which also gives the text the
 * size and the bullet of its new level; while it is typed in, only the margin moves.
 */
export const MAX_LEVEL = 8
/** what a level adds to the left margin, in pixels of a slide at 96 dpi (half an inch) */
export const LEVEL_STEP_PX = 48

/** What a pixel of the slide at 96 dpi measures in the editor */
export const editorScale = (root: HTMLElement): number =>
  parseFloat(root.dataset.scale ?? root.dataset.norm ?? '') || 1

export function shiftIndentLevel(root: HTMLElement, range: Range | null, delta: 1 | -1): void {
  if (!range) return
  const step = LEVEL_STEP_PX * editorScale(root)
  const side = root.style.writingMode ? 'marginInlineStart' : 'marginLeft'
  // a selection that ends before the first character of a paragraph (triple-click) leaves it out
  const endsAtStartOf = (d: HTMLElement): boolean => {
    if (
      range.collapsed ||
      !d.textContent ||
      !d.contains(range.endContainer) ||
      d.contains(range.startContainer)
    )
      return false
    const head = document.createRange()
    head.setStart(d, 0)
    head.setEnd(range.endContainer, range.endOffset)
    return head.toString() === ''
  }
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('div')).filter(
    (d) => !d.querySelector('div') && range.intersectsNode(d) && !endsAtStartOf(d),
  )
  for (const blk of blocks) {
    const cur = parseInt(blk.dataset.level ?? '0', 10) || 0
    const next = Math.max(0, Math.min(MAX_LEVEL, cur + delta))
    if (next) blk.dataset.level = String(next)
    else delete blk.dataset.level
    const margin = (parseFloat(blk.style[side]) || 0) + (next - cur) * step
    blk.style[side] = margin > 0 ? `${margin}px` : ''
  }
}

/** What the paragraph is a list item by, or 'none' */
export const listKind = (blk: HTMLElement): string =>
  blk.dataset.bullet ?? blk.dataset.hadBullet ?? (blk.dataset.listed ? 'char' : 'none')

/**
 * Whether Tab types a tab character rather than moving the list level: with nothing selected it does,
 * but at the start of a paragraph that shows a bullet. Whatever its level, or the placeholder it is in,
 * a paragraph without one takes the character (measured in PowerPoint for Windows).
 */
export function tabTypesCharacter(root: HTMLElement, range: Range | null): boolean {
  if (!range?.collapsed) return false
  // in a box just opened the caret stands after the paragraph rather than in it
  const at =
    range.startContainer === root
      ? root.childNodes[Math.max(0, range.startOffset - 1)]
      : range.startContainer
  const blk = Array.from(root.querySelectorAll<HTMLElement>('div')).find(
    (d) => !d.querySelector('div') && d.contains(at ?? null),
  )
  if (!blk) return false
  const head = document.createRange()
  head.setStart(blk, 0)
  head.setEnd(range.startContainer, range.startOffset)
  return head.toString() !== '' || listKind(blk) === 'none'
}
