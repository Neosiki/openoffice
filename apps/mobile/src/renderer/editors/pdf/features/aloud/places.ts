// Where the sentences are on the screen, on the pages and in the text without them alike.
import { pdfRectToCss, type PageGeom } from '../../../../../../../pdf/src/renderer/annotations'
import { flowTexts, rangeBoxes, type FlowBox, type FlowPage } from '../../flow'
import { textPlaceRects } from '../../view/text/textPlace'
import type { AloudSentence } from './sentences'

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

/** A page as the viewer draws it now. */
export interface DrawnPage {
  readonly geom: PageGeom
  readonly scale: number
}

/** The sentence's boxes on the page, in PDF user space. */
export function sentenceBoxes(page: FlowPage | null, sentence: AloudSentence): FlowBox[] {
  const text = page && flowTexts(page).find(({ key }) => key === sentence.block)
  return text ? rangeBoxes(text.source, sentence.start, sentence.end) : []
}

/** Not the reference pane beside it, which goes its own way. */
const SCROLLER = '.m-pdf-flow, .m-pdf-scroll[data-main]'

export class AloudPlaces {
  constructor(
    private readonly pageOf: (index: number) => FlowPage | null,
    private readonly drawn: ReadonlyMap<number, DrawnPage>,
  ) {}

  scroller(): HTMLElement | null {
    return document.querySelector<HTMLElement>(SCROLLER)
  }

  /** The boxes of the sentence in the window, line by line; none while its page is not drawn. */
  rects(sentence: AloudSentence): Box[] {
    const scroller = this.scroller()
    const holder = scroller?.querySelector(`[data-page="${sentence.pageIndex}"]`)
    if (!scroller || !holder) return []
    if (scroller.classList.contains('m-pdf-flow'))
      return textPlaceRects(holder, sentence.block, sentence.start, sentence.end)
    const page = this.drawn.get(sentence.pageIndex)
    if (!page) return []
    const { left, top } = holder.getBoundingClientRect()
    return sentenceBoxes(this.pageOf(sentence.pageIndex), sentence).map((box) => {
      const at = pdfRectToCss(page.geom, box, page.scale)
      return {
        left: left + at.left,
        top: top + at.top,
        right: left + at.left + at.width,
        bottom: top + at.top + at.height,
      }
    })
  }

  /** All of it shows, or its beginning when it is longer than the view. */
  inView(sentence: AloudSentence): boolean {
    const view = this.scroller()?.getBoundingClientRect()
    const rects = this.rects(sentence)
    if (!view || rects.length === 0) return false
    const top = Math.min(...rects.map((r) => r.top))
    const bottom = Math.max(...rects.map((r) => r.bottom))
    const fits = bottom - top <= view.height
    // pages beside each other: its page may be off to one side; a zoomed one shows a part of it
    const { left, right } = rects[0]!
    const across = Math.min(right, view.right) - Math.max(left, view.left)
    if (across < Math.min(right - left, view.width) / 2) return false
    return top >= view.top - 1 && (fits ? bottom : top) <= view.bottom + 1
  }

  /** The place in the list of the first one that has not gone by at the top; 0 without any. */
  firstInView(sentences: readonly AloudSentence[]): number {
    const view = this.scroller()?.getBoundingClientRect()
    if (!view) return 0
    const at = sentences.findIndex((sentence) => {
      const rects = this.rects(sentence)
      return rects.length > 0 && Math.min(...rects.map((r) => r.top)) >= view.top - 1
    })
    return Math.max(0, at)
  }

  under(x: number, y: number, sentences: readonly AloudSentence[]): AloudSentence | null {
    const slop = 3
    const hit = sentences.find((sentence) =>
      this.rects(sentence).some(
        (r) =>
          x >= r.left - slop && x <= r.right + slop && y >= r.top - slop && y <= r.bottom + slop,
      ),
    )
    return hit ?? null
  }
}
