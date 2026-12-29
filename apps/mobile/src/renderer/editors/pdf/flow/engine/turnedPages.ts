/**
 * Pages whose letters do not stand upright as the page is shown: a wide table
 * drawn on its side, or a page someone turned and saved. They read like any
 * other once the page is taken the right way round. pdf2docx turns a page for
 * cells only; what lies on its head and how its lines run are its own rules.
 */
import { liesOnItsHead } from '../../../../../../../../packages/pdf2docx/src/extract/upside-down'
import type { PdfChar } from '../../../../../../../../packages/pdf2docx/src/ir'

/** share of a page's letters that must lie on the same side for the page to be read turned */
const ON_SIDE_SHARE = 0.9
/** letters this far (radians) off a direction do not follow it; pdf2docx's own limit */
export const OFF_DIRECTION = 0.26

const isLetter = (c: PdfChar): boolean => !c.isGenerated && c.text.trim() !== ''

/** Quarter turns clockwise that set a page's letters upright, 0 when they run in several directions. */
export function turnToUpright(chars: readonly PdfChar[]): number {
  const quarters = [0, 0, 0, 0]
  const letters = chars.filter(isLetter)
  for (const { angle } of letters) {
    const quarter = Math.round(angle / (Math.PI / 2))
    if (Math.abs(angle - quarter * (Math.PI / 2)) <= OFF_DIRECTION) quarters[(quarter + 4) % 4]!++
  }
  const at = quarters.findIndex((n) => n >= ON_SIDE_SHARE * letters.length)
  if (at === 2 && !liesOnItsHead(letters, quarters[2]!, letters.length)) return 0
  return at <= 0 ? 0 : 4 - at
}
