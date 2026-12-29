/**
 * PowerPoint saves its own drawing of a histogram, a waterfall and the other charts of the 2014
 * extension beside the chart. While the chart is as it was saved that drawing is shown; an edit, a
 * new theme or another shape of frame makes it a picture of something else.
 */
import {
  addChart,
  addImageMediaAndRel,
  applyThemeToArchive,
  commitSaved,
  createBlankPptx,
  editChartElement,
  openPptx,
  reparseDeck,
  savePptx,
  type ChartElement,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildRenderSlide, type ChartRenderNode } from '../src/index'

/** A PNG header of 400 × 200 pixels: all the layout reads of a picture. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.from([0, 0, 1, 0x90, 0, 0, 0, 0xc8, 8, 6, 0, 0, 0, 0, 0, 0, 0]),
])
const url = `data:image/png;base64,${PNG.toString('base64')}`

let opened: OpenedPptx
const chart = () => opened.deck.slides[0]!.elements.find((e) => e.type === 'chart') as ChartElement
const node = () =>
  buildRenderSlide(opened.deck.slides[0]!, opened.deck.size, {
    fitWidthPx: 1280,
    media: (ref) => (ref === chart().savedPicture ? url : undefined),
  }).nodes.find((n) => n.type === 'chart') as ChartRenderNode

beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
  const slide = opened.deck.slides[0]!
  addChart(opened, 0, {
    kind: 'histogram',
    categories: ['a', 'b', 'c', 'd'],
    series: [{ name: 'Scores', values: [1, 4, 6, 9] }],
    offset: { x: 0, y: 0, cx: 4000000, cy: 2000000 },
  })
  const { rid } = addImageMediaAndRel(opened, slide, PNG, 'png')!
  const el = opened.deck.slides[0]!.elements.find((e) => e.type === 'chart')!
  expect(el.anchor.originalXml).toContain('<mc:Fallback/>')
  el.anchor.originalXml = el.anchor.originalXml.replace(
    '<mc:Fallback/>',
    '<mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="9" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
      `<p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4000000" cy="2000000"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></mc:Fallback>',
  )
  opened.deck.slides[0]!.structureDirty = true
  opened = await openPptx(await savePptx(opened))
})

describe('the picture saved beside a newer chart', () => {
  it('is what an untouched chart shows, still as a chart', () => {
    expect(chart().savedPicture).toMatch(/^ppt\/media\//)
    expect(node().bgFill).toMatchObject({ kind: 'image', dataUrl: url })
    expect(node().bars).toEqual([])
    expect(node().styleInfo?.kind).toBe('histogram')
  })

  it('gives way when the frame has another shape', () => {
    chart().transform.offset.cx = 3000000
    expect(node().bgFill).toBeUndefined()
    expect(node().bars.length).toBeGreaterThan(0)
  })

  it('leaves the file with an edit of the chart', async () => {
    expect(
      editChartElement(opened, 0, chart().id, {
        categories: ['a', 'b'],
        series: [{ name: 'Scores', values: [2, 8] }],
      }),
    ).toBe(true)
    opened = await openPptx(await savePptx(opened))
    expect(chart().savedPicture).toBeUndefined()
    expect(chart().anchor.originalXml).toContain('<mc:Fallback/>')
    expect(node().bars.length).toBeGreaterThan(0)
  })

  it('leaves with a new theme, whose colours it does not have', () => {
    commitSaved(opened)
    expect(applyThemeToArchive(opened, { name: 'T', colors: { accent1: '#112233' } })).toBe(1)
    opened = reparseDeck(opened)
    expect(chart().savedPicture).toBeUndefined()
  })
})
