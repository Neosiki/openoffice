// The lines of print a strip of tape lines up with: the page's text runs (recognized ones where a
// scan was read) joined line by line, as they lie on the page. Read once a page and document, when
// [Tape] is on over it.
import {
  pdfRectToCss,
  pdfToView,
  quadToRect,
} from '../../../../../../../../pdf/src/renderer/annotations'
import type { PageGeom } from '../../../../../../../../pdf/src/shared/page-geom'
import { runsWithOcr } from '../../../ocr/ocrPages'
import type { PdfOpenedDocument } from '../../../view'
import {
  selectionQuads,
  textRunsOf,
  type PdfTextStyleLike,
  type TextRun,
} from '../../annot/textRuns'
import type { PrintLine } from './tapeModel'

type ReadModel = Pick<PdfOpenedDocument, 'proxy' | 'pages'>

const reads = new WeakMap<ReadModel, Map<number, Promise<readonly TextRun[]>>>()

function readRuns(model: ReadModel, pageIndex: number): Promise<readonly TextRun[]> {
  let pages = reads.get(model)
  if (!pages) reads.set(model, (pages = new Map()))
  let running = pages.get(pageIndex)
  if (!running) {
    running = (async () => {
      // a page added while editing has no print
      if (pageIndex >= model.pages.length) return []
      const page = await model.proxy.getPage(pageIndex + 1)
      const { items, styles } = await page.getTextContent()
      return textRunsOf(items, styles as Record<string, PdfTextStyleLike | undefined>)
    })().catch(() => [])
    pages.set(pageIndex, running)
  }
  return running
}

/** The lines of a page in page view units, y down. */
export async function printLines(
  model: ReadModel,
  pageIndex: number,
  geom: PageGeom,
): Promise<readonly PrintLine[]> {
  const runs = runsWithOcr(model, pageIndex, await readRuns(model, pageIndex))
  const last = runs.at(-1)
  if (!last) return []
  const all = selectionQuads(
    runs,
    { run: 0, offset: 0 },
    { run: runs.length - 1, offset: last.str.length },
  )
  return all.map((quad) => {
    const { left, top, width, height } = pdfRectToCss(geom, quadToRect(quad), 1)
    // a quad begins with the two ends of its line
    const [x1, y1] = pdfToView(geom, quad[0]!, quad[1]!)
    const [x2, y2] = pdfToView(geom, quad[2]!, quad[3]!)
    const upright = Math.abs(y2 - y1) > Math.abs(x2 - x1)
    return { x: left, y: top, width, height, upright }
  })
}
