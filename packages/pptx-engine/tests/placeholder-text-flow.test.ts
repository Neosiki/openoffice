import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  createBlankPptx,
  generateParagraphXml,
  openPptx,
  savePptx,
  setElementParagraphFormat,
  setElementTextBodyProps,
  type TextElement,
} from '../src/index'

const TEXT = '<a:p><a:r><a:t>x</a:t></a:r></a:p>'

/** A deck whose layout body states a flow (and a list style), with one slide body on it that states `own`. */
async function deck(layoutBody: string, own: string, paragraphs = TEXT, layoutStyle = '') {
  const zip = await JSZip.loadAsync(await createBlankPptx())
  const body = (bodyPr: string, inner: string, style = '') =>
    '<p:sp><p:nvSpPr><p:cNvPr id="77" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="77"/></p:nvPr></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="1000000"/></a:xfrm></p:spPr>' +
    `<p:txBody>${bodyPr}<a:lstStyle>${style}</a:lstStyle>${inner}</p:txBody></p:sp></p:spTree>`
  const rels = await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')
  const layout = `ppt/slideLayouts/${/slideLayouts\/(slideLayout\d+\.xml)/.exec(rels)![1]}`
  for (const [path, xml] of [
    [layout, body(layoutBody, '<a:p/>', layoutStyle)],
    ['ppt/slides/slide1.xml', body(own, paragraphs)],
  ] as const)
    zip.file(path, (await zip.file(path)!.async('string')).replace('</p:spTree>', xml))
  const opened = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
  const slide = opened.deck.slides[0]!
  return { opened, slide, el: slide.elements.find((e) => e.name === 'Body') as TextElement }
}

describe('the text flow of a placeholder', () => {
  it('comes from the layout, and what the shape says itself comes first', async () => {
    const stated =
      '<a:bodyPr vert="eaVert" numCol="2" wrap="none"><a:normAutofit fontScale="70000"/></a:bodyPr>'
    const inherited = (await deck(stated, '<a:bodyPr/>')).el.text!
    expect(inherited).toMatchObject({
      autofit: 'shrink',
      fontScale: 0.7,
      vert: 'eaVert',
      numCol: 2,
    })
    expect(inherited.wrap).toBe(false)
    const own = '<a:bodyPr vert="horz" numCol="1" wrap="square"><a:normAutofit/></a:bodyPr>'
    const overruled = (await deck(stated, own)).el.text!
    expect(overruled).toMatchObject({ autofit: 'shrink', wrap: true })
    for (const key of ['fontScale', 'vert', 'numCol'] as const)
      expect(overruled[key]).toBeUndefined()
  })

  it('is stated outright when an edit goes back to the default the layout overrules', async () => {
    const { opened, slide, el } = await deck('<a:bodyPr vert="eaVert" numCol="2"/>', '<a:bodyPr/>')
    setElementTextBodyProps(slide, el.id, { vert: 'horz', numCol: 1 })
    expect(el.anchor.originalXml).toMatch(/<a:bodyPr[^>]*\svert="horz"/)
    const back = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements
    const text = (back.find((e) => e.name === 'Body') as TextElement).text!
    expect(text.vert).toBeUndefined()
    expect(text.numCol).toBeUndefined()
  })
})

describe('an empty paragraph', () => {
  const run = (sz: number) => `<a:r><a:rPr sz="${sz}00"/><a:t>x</a:t></a:r>`
  const sizes = async (paragraphs: string) =>
    (await deck('<a:bodyPr/>', '<a:bodyPr/>', paragraphs)).el.text!.paragraphs.map(
      (p) => p.runs[0]?.fontSize,
    )

  // Measured in PowerPoint for Windows
  it('goes on in the size the paragraph before ends in', async () => {
    expect(await sizes(`<a:p>${run(16)}${run(12)}</a:p><a:p/><a:p/><a:p>${run(24)}</a:p>`)).toEqual(
      [16, 12, 12, 24],
    )
    // the mark of that paragraph comes before its text
    expect(await sizes(`<a:p>${run(16)}<a:endParaRPr sz="4000"/></a:p><a:p/>`)).toEqual([16, 40])
  })

  it('keeps to its own mark, even one that states no size', async () => {
    const [, blank] = await sizes(`<a:p>${run(16)}</a:p><a:p><a:endParaRPr lang="ko-KR"/></a:p>`)
    expect(blank).not.toBe(16)
    expect(await sizes(`<a:p>${run(16)}</a:p><a:p><a:endParaRPr sz="3000"/></a:p>`)).toEqual([
      16, 30,
    ])
  })

  it('is saved as it was', async () => {
    const paragraphs = `<a:p>${run(16)}</a:p><a:p/><a:p>${run(24)}</a:p>`
    const { opened } = await deck('<a:bodyPr/>', '<a:bodyPr/>', paragraphs)
    opened.deck.slides[0]!.structureDirty = true
    const zip = await JSZip.loadAsync(await savePptx(opened))
    expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain(paragraphs)
  })
})

describe('paragraph settings a layout states', () => {
  const style =
    '<a:lvl1pPr algn="dist" defTabSz="457200"><a:tabLst><a:tab pos="1905000" algn="r"/><a:tab pos="914400"/></a:tabLst>' +
    '<a:defRPr><a:latin typeface="Arial"/><a:ea typeface="Batang"/></a:defRPr></a:lvl1pPr>'
  const first = async (paragraph: string) =>
    (await deck('<a:bodyPr/>', '<a:bodyPr/>', paragraph, style)).el.text!.paragraphs[0]!

  it('reach the paragraph: tab stops in order, the tab grid, the kind of justified', async () => {
    expect(await first(TEXT)).toMatchObject({
      align: 'justify',
      justifyKind: 'dist',
      defTabSz: 457200,
      tabStops: [{ pos: 914400 }, { pos: 1905000, algn: 'r' }],
    })
    const own = await first(TEXT.replace('<a:p>', '<a:p><a:pPr algn="just" defTabSz="1000"/>'))
    expect(own).toMatchObject({ align: 'justify', defTabSz: 1000 })
    expect(own.justifyKind).toBeUndefined()
    expect(own.tabStops).toHaveLength(2)
  })

  it('a bullet like ■ before Latin letters knows the East Asian face of the text', async () => {
    const bullet = (rest: string) =>
      first(TEXT.replace('<a:p>', `<a:p><a:pPr>${rest}</a:pPr>`).replace('>x<', '>Latin<'))
    expect((await bullet('<a:buChar char="■"/>')).runs[0]).toMatchObject({
      fontFamily: 'Arial',
      eaFamily: 'Batang',
    })
    // a bullet font of its own needs no other
    const own = await bullet('<a:buFont typeface="Arial"/><a:buChar char="■"/>')
    expect(own.runs[0]!.eaFamily).toBeUndefined()
  })
})

describe('distributed text', () => {
  it('stays distributed through a rebuild, until an alignment is chosen', async () => {
    const dist = TEXT.replace('<a:p>', '<a:p><a:pPr algn="dist"/>')
    const { slide, el } = await deck('<a:bodyPr/>', '<a:bodyPr/>', dist)
    expect(generateParagraphXml(el.text!.paragraphs[0]!)).toContain('algn="dist"')
    setElementParagraphFormat(slide, el.id, { align: 'justify' })
    expect(generateParagraphXml(el.text!.paragraphs[0]!)).toContain('algn="just"')
  })
})
