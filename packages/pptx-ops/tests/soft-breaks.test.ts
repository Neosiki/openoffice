import { beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  createBlankPptx,
  openPptx,
  patchSlideXml,
  type OpenedPptx,
  type TextElement,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import '../src/ops/index'

// A soft break has properties of its own (a:br > a:rPr), and a line with nothing else on it is as
// high as they say. The editor hands every run back, breaks included: one nobody touched stays as
// the file had it, and one that was made larger with the text around it says so.

const BREAKS = '<a:br/><a:br><a:rPr lang="en-US" sz="4000"/></a:br>'
let opened: OpenedPptx

beforeEach(async () => {
  const zip = await JSZip.loadAsync(await createBlankPptx({ lang: 'en-US' }))
  const path = 'ppt/slides/slide1.xml'
  const box =
    '<p:sp><p:nvSpPr><p:cNvPr id="9" name="box"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4000000" cy="900000"/></a:xfrm></p:spPr>' +
    '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>one</a:t></a:r>' +
    `${BREAKS}<a:r><a:rPr lang="en-US"/><a:t>two</a:t></a:r></a:p></p:txBody></p:sp>`
  const xml = await zip.file(path)!.async('string')
  zip.file(path, xml.replace('</p:spTree>', `${box}</p:spTree>`))
  opened = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
})

const element = () => opened.deck.slides[0]!.elements.at(-1) as TextElement
/** what the editor sends back once `change` was made to the runs it showed */
const commit = (
  change: (run: { text: string; fontSize?: number }, at: number) => object,
): string => {
  const runs = element().text!.paragraphs[0]!.runs.map((run, at) => {
    const shown = {
      text: run.text,
      srcRun: at,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      fontSize: run.fontSize ?? 18,
      color: run.color,
    }
    return { ...shown, ...change(shown, at) }
  })
  const done = runTxn(opened, {
    ops: [
      {
        op: 'setText',
        target: { slide: 0, el: element().id },
        paragraphs: [{ srcPara: 0, runs }],
      },
    ],
  })
  expect(done.failures).toBeUndefined()
  return patchSlideXml(opened.deck.slides[0]!)
}

describe('soft breaks in edited text', () => {
  it('stay as they were when other text changes', () => {
    const xml = commit((_, at) => (at ? {} : { text: 'first' }))
    expect(xml).toContain('<a:t>first</a:t>')
    expect(xml).toContain(BREAKS)
  })

  it('take what is set on them', () => {
    const xml = commit(() => ({ fontSize: 28 }))
    expect(xml.match(/<a:br><a:rPr [^>]*sz="2800"[^>]*\/><\/a:br>/g)).toHaveLength(2)
  })
})
