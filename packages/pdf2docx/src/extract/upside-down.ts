/**
 * Pages that lie on their head: someone turned the sheet by 180° and saved it.
 * Read as they stand, every line comes out from its last letter to its first.
 */
import type { Rect } from '../geometry'
import type { PdfChar, RawPath } from '../ir'

/** share of a page's letters that must lie on their head for the page to be turned */
const ON_HEAD_SHARE = 0.9
/** a gap between letters, their own margins not counted, over this share of their size is a space */
const SPACE_GAP = 0.15

const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u
const isLetter = (c: PdfChar): boolean => !c.isGenerated && c.text.trim() !== ''

function lastOf(chars: readonly PdfChar[], is: (c: PdfChar) => boolean): PdfChar | undefined {
  for (let i = chars.length - 1; i >= 0; i--) if (is(chars[i]!)) return chars[i]
  return undefined
}

/**
 * Whether the page itself lies on its head. `onHead` of its `total` letters
 * say so by their angle, but a font drawn through a mirrored matrix gives the
 * same angle to letters that stand upright: those stand on their line, and
 * the letters of a turned page hang down from it.
 */
export function liesOnItsHead(chars: readonly PdfChar[], onHead: number, total: number): boolean {
  if (onHead < ON_HEAD_SHARE * total) return false
  let down = 0
  for (const c of chars) {
    if (isLetter(c)) down += Math.sign(2 * c.originY - c.box.y0 - c.box.y1)
  }
  return down > 0
}

interface PageContent {
  chars: PdfChar[]
  boxes: Rect[]
  paths: RawPath[]
}

/** Turns what is on the page by `turn`, in place, and gives its letters in reading order. */
export function setUpright(
  { chars, boxes, paths }: PageContent,
  turn: { point: (x: number, y: number) => [number, number]; rect: (r: Rect) => void },
): PdfChar[] {
  for (const c of chars) {
    turn.rect(c.box)
    turn.rect(c.looseBox)
    const [x, y] = turn.point(c.originX, c.originY)
    c.originX = x
    c.originY = y
  }
  for (const box of boxes) turn.rect(box)
  for (const p of paths) {
    if (p.clipBox) turn.rect(p.clipBox)
    for (const pt of p.subpaths.flatMap((sub) => sub.points)) {
      const [x, y] = turn.point(pt.x, pt.y)
      pt.x = x
      pt.y = y
    }
  }
  return inReadingOrder(chars)
}

/** PDFium hands the letters out as they lay: a line can come from its end to its beginning. */
export function inReadingOrder(chars: readonly PdfChar[]): PdfChar[] {
  const out: PdfChar[] = []
  let line: PdfChar[] = []
  const end = (): void => {
    out.push(...(runsBackwards(line) ? reversed(line) : line))
    line = []
  }
  for (const c of chars) {
    const last = lastOf(line, isLetter)
    if (last && isLetter(c) && Math.abs(c.originY - last.originY) > 0.5 * last.fontSize) end()
    if (c.code === 0x0d || c.code === 0x0a) {
      end()
      out.push(c)
    } else line.push(c)
  }
  end()
  return out
}

function runsBackwards(line: readonly PdfChar[]): boolean {
  const letters = line.filter(isLetter)
  if (letters.some((c) => RTL.test(c.text))) return false
  let back = 0
  for (let i = 1; i < letters.length; i++) {
    back += Math.sign(letters[i - 1]!.originX - letters[i]!.originX)
  }
  return back > 0
}

/** Of the spaces PDFium put in itself, only those with room for one stay. */
function reversed(line: readonly PdfChar[]): PdfChar[] {
  const back = [...line].reverse()
  return back.filter((c, i) => {
    if (!c.isGenerated) return true
    const before = lastOf(back.slice(0, i), (other) => !other.isGenerated)
    const after = back.slice(i + 1).find((other) => !other.isGenerated)
    if (!before || !after) return false
    const gap = after.looseBox.x0 - before.looseBox.x1
    return gap > SPACE_GAP * before.fontSize && before.text.trim() !== ''
  })
}
