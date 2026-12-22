/**
 * Picking a saved hand-highlighter stroke with no tool armed (spec S14). It lies over the
 * words it marks, so it takes no pointer target of its own: a drag from those words must
 * still select them. The page's plain click asks here instead, as for text highlights.
 */
import { rewriteInkTool, type SavedEditableAnnot } from '../../shared/saved-annots'

/** A saved stroke shown as a highlighter: this app's, or another app's see-through ink */
export const isHighlighterInk = (a: SavedEditableAnnot): boolean =>
  rewriteInkTool(a) === 'highlighter'

/** Narrowest target and the slack beside a stroke, in screen pixels (as InkLayer's targets) */
const MIN_TARGET_PX = 12
const SLACK_PX = 8

function distanceToPath(path: readonly number[], x: number, y: number): number {
  let best = Infinity
  for (let i = 0; i + 1 < path.length; i += 2) {
    const [ax, ay] = [path[i]!, path[i + 1]!]
    const [bx, by] = [path[i + 2] ?? ax, path[i + 3] ?? ay]
    const [dx, dy] = [bx - ax, by - ay]
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy))
  }
  return best
}

/**
 * The topmost saved highlighter stroke at (x, y) in PDF space, never a signature.
 * `pxPerUnit` is the size of one PDF unit on screen (zoom times the page's user unit).
 */
export function highlighterInkAt(
  annots: readonly SavedEditableAnnot[],
  x: number,
  y: number,
  pxPerUnit: number,
): SavedEditableAnnot | null {
  for (let i = annots.length - 1; i >= 0; i--) {
    const a = annots[i]!
    if (a.type !== 'ink' || a.signature || !isHighlighterInk(a)) continue
    const reach = Math.max(MIN_TARGET_PX, a.width * pxPerUnit + SLACK_PX) / 2 / pxPerUnit
    if (a.paths.some((p) => distanceToPath(p, x, y) <= reach)) return a
  }
  return null
}
