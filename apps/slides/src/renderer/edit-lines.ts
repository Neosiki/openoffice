/**
 * How the lines of the text being edited stand below each other. The layout engine says it when the
 * text is opened and again when it is committed; a size or a spacing changed in between moves them in
 * proportion, so that larger text does not run into the lines around it meanwhile.
 */
import type { TextLine } from '@genoffice/pptx-render'

/** Keeps with a paragraph what its lines go by; `height` is that of the lowest of them. */
export function keepLineLook(p: HTMLElement, lines: TextLine[], height: number): void {
  const { para, runs } = lines.find((line) => (line.advance ?? line.height) <= height) ?? lines[0]!
  const size = Math.max(0, ...runs.flatMap((r) => (r.isBullet ? [] : [r.fontSizePx])))
  const pct = para?.lineSpacingPct ?? 100
  // a line of an exact height does not go by its text
  if (size && pct && !para?.lineExactPt) p.dataset.lineRatio = String(height / size / (pct / 100))
  if (para?.lineSpacingPct) p.dataset.linePct = String(pct)
  if (para?.spaceBeforePt != null) p.dataset.before = String(para.spaceBeforePt)
  if (para?.spaceAfterPt != null) p.dataset.after = String(para.spaceAfterPt)
}

const pxOf = (pt: number, root: HTMLElement): number =>
  ((pt * 96) / 72) * (parseFloat(root.dataset.norm ?? '') || 1)

/** Makes the lines of a paragraph as high as the text in them is now. */
export function refitLines(p: HTMLElement): void {
  const { lineRatio, lineSpacingPt, lineSpacingPct, linePct } = p.dataset
  const ratio = (Number(lineRatio) * Number(lineSpacingPct ?? linePct ?? 100)) / 100
  if (!ratio && !lineSpacingPt) return
  const sizes = new Map<HTMLElement, number>()
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_ALL)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const holds = n instanceof Text ? n.data : n.nodeName === 'BR'
    if (holds && n.parentElement)
      sizes.set(n.parentElement, parseFloat(getComputedStyle(n.parentElement).fontSize) || 0)
  }
  if (!sizes.size) return
  // text that is in no run stands in the lines themselves
  const least = sizes.get(p) ?? Math.min(...sizes.values())
  sizes.delete(p)
  p.style.lineHeight = `${lineSpacingPt ? pxOf(Number(lineSpacingPt), p.parentElement!) : least * ratio}px`
  // the runs count for nothing in the height of a line, but for those that stand out of it
  for (const [el, size] of sizes) {
    if (!lineSpacingPt && size > least + 0.05) el.style.lineHeight = `${size * ratio}px`
    else el.style.lineHeight = el.dataset.runContainer ? '0' : ''
  }
}

/**
 * A break within a paragraph is a newline in its text. The browser shows no line after one that ends
 * the paragraph, and puts what is typed there before it, unless something holds that line open.
 */
export function holdLastLine(p: HTMLElement): void {
  let last: ChildNode | null = p.lastChild
  while (last?.lastChild) last = last.lastChild
  if (last instanceof Text && last.data.endsWith('\n')) last.after(document.createElement('br'))
}

/** Breaks the line where `range` is, and leaves it after the break. */
export function breakLine(root: HTMLElement, range: Range): void {
  range.deleteContents()
  const newline = document.createTextNode('\n')
  range.insertNode(newline)
  // what is left of the text node the caret was at the end of
  const rest = newline.nextSibling
  if (rest instanceof Text && !rest.length) rest.remove()
  const p = [...root.children].find((el) => el.contains(newline))
  if (p instanceof HTMLElement) holdLastLine(p)
  range.setStartAfter(newline)
  range.collapse(true)
}

/** Shows a space before or after a paragraph that was set to `pt`. */
export function respace(p: HTMLElement, side: 'before' | 'after', pt: number): void {
  const root = p.parentElement
  const had = p.dataset[side]
  p.dataset[side] = String(pt)
  const below = side === 'before' ? p : p.nextElementSibling
  // the first line keeps to the top of the box
  if (!root || had === undefined || !(below instanceof HTMLElement) || below === root.firstChild)
    return
  const edge = root.style.writingMode ? 'marginBlockStart' : 'marginTop'
  const gap = (parseFloat(below.style[edge]) || 0) + pxOf(pt - Number(had), root)
  below.style[edge] = gap > 0 ? `${gap}px` : ''
}
