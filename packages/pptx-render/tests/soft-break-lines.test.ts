import { describe, expect, it } from 'vitest'
import { parseSlide, type TextElement } from '@genoffice/pptx-engine'
import { layoutText, makeViewport, type FontMetricsProvider } from '../src/index'

/** every face as PowerPoint sets Malgun Gothic: a line 1.2 times the size */
const metrics: FontMetricsProvider = {
  metrics: ({ fontSizePx }) => ({ ascent: fontSizePx * 0.9, descent: fontSizePx * 0.3 }),
  measure: (text, { fontSizePx }) => text.length * fontSizePx * 0.5,
} as FontMetricsProvider

const run = (text: string) => `<a:r><a:rPr sz="2000"/><a:t>${text}</a:t></a:r>`
const br = (size?: number) => `<a:br><a:rPr${size ? ` sz="${size * 100}"` : ''}/></a:br>`
const mark = (size: number) => `<a:endParaRPr sz="${size * 100}"/>`

/** the heights of the lines of a paragraph, in points */
function lineHeights(paragraph: string): number[] {
  const slideXml =
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4000000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${paragraph}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  const slide = parseSlide({ path: 'ppt/slides/slide1.xml', slideXml, ctx: {} })
  const { lines } = layoutText({
    body: (slide.elements[0] as TextElement).text!,
    boxWidthPx: 420,
    boxHeightPx: 60,
    metrics,
    vp: makeViewport({ cx: 12192000, cy: 6858000 }, 1280),
  })
  return lines.map((l) => Math.round(l.height * 0.75 * 10) / 10)
}

// measured in PowerPoint for Windows, with 20 pt text around the breaks
describe('how high a line made by a soft break is', () => {
  it('a break after text counts for nothing', () => {
    expect(lineHeights(run('one') + br(40) + run('two'))).toEqual([24, 24])
    expect(lineHeights(run('one') + br(10) + run('two'))).toEqual([24, 24])
  })

  it('a break alone on its line is as high as its own size', () => {
    expect(lineHeights(run('one') + br(20) + br(40) + run('two'))).toEqual([24, 48, 24])
    expect(lineHeights(run('one') + br(40) + br(20) + run('two'))).toEqual([24, 24, 24])
    expect(lineHeights(run('one') + br(10) + br(10) + run('two'))).toEqual([24, 12, 24])
    expect(lineHeights(br(40) + run('one'))).toEqual([48, 24])
  })

  it('one that states no size has the default one, not that of the text', () => {
    expect(lineHeights(run('one') + br() + br() + run('two'))).toEqual([24, 21.6, 24])
    expect(lineHeights('<a:br/>' + run('one'))).toEqual([21.6, 24])
  })

  it('the line after the last break goes by the paragraph mark, or by the break without one', () => {
    expect(lineHeights(run('one') + br(40))).toEqual([24, 48])
    expect(lineHeights(run('one') + br(40) + mark(10))).toEqual([24, 12])
    expect(lineHeights(run('one') + br(20) + mark(40))).toEqual([24, 48])
    expect(lineHeights(br(40) + mark(10))).toEqual([48, 12])
  })
})
