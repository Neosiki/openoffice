/**
 * One page at a time, aside from the screen, the way it is to be printed: at
 * full size, without what only the screen has (guide lines, the page number in
 * the corner, marks of controls and comments).
 *
 * What the desktop hides on paper is listed in its style sheet (`@media
 * print`); that part is put to work here for the staged page alone.
 */
import desktopCss from '../../../../../../docs/src/renderer/styles.css?inline'
import { svgOf, type DomSvg } from '../../shared/domSvg'
import { printStyles } from '../page/scopedStyles'

const SCOPE = '.m-docx-print'

/** A comment is not shown on the phone's pages, only that there is one; neither goes out. */
const OWN_CSS = `
${SCOPE} .doc-comment, ${SCOPE} .doc-comment-resolved, ${SCOPE} .comment-pending {
  background: none !important; border-bottom: 0 !important; }
${SCOPE} [data-made~="before"]::before, ${SCOPE} [data-made~="after"]::after {
  content: none !important; }
${SCOPE} .pv-scroll > .pv-page {
  zoom: 1 !important; margin: 0 !important; contain: none !important; box-shadow: none !important;
  content-visibility: visible !important; height: var(--pv-page-h) !important; }
`

export interface StagedPage extends DomSvg {
  readonly width: number
  readonly height: number
}

export class PageStage {
  private readonly host = document.createElement('div')
  private readonly scroll = document.createElement('div')

  /** `root`: the element the shown pages hang on, for the values the document sets there. */
  constructor(root: HTMLElement) {
    this.host.className = 'm-docx-page-scope m-docx-page-stack m-docx-print'
    this.host.lang = root.lang
    this.host.setAttribute('aria-hidden', 'true')
    this.host.style.cssText = root.style.cssText
    // Not `visibility: hidden`: that would come down to everything on the page.
    this.host.style.cssText +=
      ';position:fixed;left:-30000px;top:0;right:auto;bottom:auto;width:3000px;height:3000px;visibility:visible;pointer-events:none'
    this.host.style.setProperty('--docx-paper-zoom', '1')
    const style = document.createElement('style')
    style.textContent = printStyles(document, desktopCss, SCOPE) + OWN_CSS
    const preview = document.createElement('div')
    preview.className = 'pagination-preview'
    this.scroll.className = 'pv-scroll'
    preview.append(this.scroll)
    this.host.append(style, preview)
    document.body.append(this.host)
  }

  async draw(shown: HTMLElement): Promise<StagedPage> {
    const page = shown.cloneNode(true) as HTMLElement
    this.scroll.replaceChildren(page)
    try {
      await picturesIn(page)
      const width = parseFloat(shown.style.width)
      const height = parseFloat(shown.style.height)
      const unknown = makeGenerated(page)
      const drawn = await svgOf(page, width, height)
      return { ...drawn, lost: drawn.lost + unknown, width, height }
    } finally {
      this.scroll.replaceChildren()
    }
  }

  dispose(): void {
    this.host.remove()
  }
}

const LOAD_MS = 15_000

/** Waits for the pictures on the page: some of them have no size until they are there. */
async function picturesIn(page: HTMLElement): Promise<void> {
  const box = page.getBoundingClientRect()
  await Promise.all(
    [...page.querySelectorAll('img')].map(async (image) => {
      image.loading = 'eager'
      if (!image.getAttribute('src')) return
      if (!image.complete) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, LOAD_MS)
          const done = () => {
            clearTimeout(timer)
            resolve()
          }
          image.addEventListener('load', done, { once: true })
          image.addEventListener('error', done, { once: true })
        })
      }
      const { top, bottom } = image.getBoundingClientRect()
      // Off the page: it is only there for the layout.
      if (bottom > box.top && top < box.bottom) await image.decode().catch(() => undefined)
    }),
  )
}

/** What a box made by the style sheet (`::before`) takes along when it becomes an element. */
const TAKEN = [
  ...['display', 'position', 'top', 'right', 'bottom', 'left', 'float', 'z-index', 'box-sizing'],
  ...['margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'width', 'height'],
  ...['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'overflow', 'opacity'],
  ...['top', 'right', 'bottom', 'left'].flatMap((side) =>
    ['width', 'style', 'color'].map((part) => `border-${side}-${part}`),
  ),
  ...['background-color', 'background-image', 'background-size', 'background-repeat'],
  ...['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-caps'],
  ...['line-height', 'letter-spacing', 'text-indent', 'text-align', 'vertical-align', 'transform'],
  ...['white-space', 'direction', 'visibility', 'text-decoration-line', 'writing-mode'],
]

/** How far out of the page a box can stand and still have something on it, px. */
const REACH = 200

/**
 * Turns the text and lines the style sheet makes (list marks, dots of a table of contents, the
 * rule over footnotes) into elements: there is no asking where a made box is. Returns how many
 * could not be told.
 */
export function makeGenerated(page: HTMLElement): number {
  const view = page.ownerDocument.defaultView as Window
  const paper = page.getBoundingClientRect()
  const numbers = new CounterValues(page)
  const found: { element: HTMLElement; which: 'before' | 'after'; made: HTMLElement }[] = []
  let unknown = 0
  for (const element of page.querySelectorAll<HTMLElement>('*')) {
    if (element.closest('svg')) continue
    const box = element.getBoundingClientRect()
    if (box.bottom < paper.top - REACH || box.top > paper.bottom + REACH) continue
    for (const which of ['before', 'after'] as const) {
      const style = view.getComputedStyle(element, `::${which}`)
      if (style.content === 'none' || style.content === 'normal' || style.content === '') continue
      if (style.display === 'none' || style.visibility !== 'visible') continue
      const text = generatedText(style.content, element, numbers)
      if (text === null) {
        unknown += 1
        continue
      }
      // An empty box that paints nothing only holds room: it can stay what it is.
      if (text === '' && !paints(style)) continue
      const made = page.ownerDocument.createElement('span')
      for (const name of TAKEN) {
        const value = style.getPropertyValue(name)
        if (value !== '') made.style.setProperty(name, value, 'important')
      }
      made.textContent = text
      found.push({ element, which, made })
    }
  }
  // Only now: an element put in would change what the style sheet says of the ones after it.
  for (const { element, which, made } of found) {
    element.dataset.made = `${element.dataset.made ?? ''} ${which}`.trim()
    if (which === 'before') element.prepend(made)
    else element.append(made)
  }
  return unknown
}

function paints(style: CSSStyleDeclaration): boolean {
  return (
    style.backgroundImage !== 'none' ||
    !/^(transparent|rgba\([^)]*,\s*0\))$/.test(style.backgroundColor) ||
    ['top', 'right', 'bottom', 'left'].some(
      (side) => parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0,
    )
  )
}

/** The text of a computed `content`; null when it holds something this does not know. */
export function generatedText(
  content: string,
  element: Element,
  numbers: { of(element: Element, name: string): number },
): string | null {
  let text = ''
  const token =
    /\s*(?:"((?:[^"\\]|\\.)*)"|attr\(([\w-]+)[^)]*\)|counter\(([\w-]+)\s*\)|(\/)|(\S+))/gsy
  while (token.lastIndex < content.length) {
    const match = token.exec(content)
    if (!match) break
    const [, quoted, attribute, counter, spoken, other] = match
    if (quoted !== undefined) {
      text += quoted.replace(
        /\\(?:([0-9a-fA-F]{1,6})\s?|(.))/gs,
        (_, code: string, char: string) => (code ? String.fromCodePoint(parseInt(code, 16)) : char),
      )
    } else if (attribute !== undefined) text += element.getAttribute(attribute) ?? ''
    else if (counter !== undefined) text += String(numbers.of(element, counter))
    // After the slash: words for a screen reader.
    else if (spoken !== undefined) break
    else if (other !== undefined) return null
  }
  return text
}

/** CSS counters, which can be shown but not asked for. */
class CounterValues {
  private readonly known = new Map<string, Map<Element, number>>()

  constructor(private readonly page: HTMLElement) {}

  of(element: Element, name: string): number {
    let values = this.known.get(name)
    if (!values) {
      values = this.count(name)
      this.known.set(name, values)
    }
    return values.get(element) ?? 0
  }

  private count(name: string): Map<Element, number> {
    const values = new Map<Element, number>()
    const view = this.page.ownerDocument.defaultView as Window
    let value = 0
    const said = (list: string, usual: number): number | null => {
      const match = new RegExp(`(?:^|\\s)${name}(?:\\s+(-?\\d+))?(?:\\s|$)`).exec(list)
      return match ? Number(match[1] ?? usual) : null
    }
    for (const element of this.page.querySelectorAll('*')) {
      const style = view.getComputedStyle(element)
      value = said(style.counterReset, 0) ?? value
      value += said(style.counterIncrement, 1) ?? 0
      value = said(style.counterSet, 0) ?? value
      values.set(element, value)
    }
    return values
  }
}
