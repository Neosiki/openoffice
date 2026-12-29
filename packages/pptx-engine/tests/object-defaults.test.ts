import { describe, expect, it } from 'vitest'
import {
  createBlankPptx,
  duplicateSlide,
  insertObject,
  newObject,
  objectDefaultKind,
  openPptx,
  parseMasterPart,
  savePptx,
  setObjectDefault,
  type NewObject,
  type OpenedPptx,
  type SlideElement,
  type TextElement,
} from '../src/index'

const THEME = 'ppt/theme/theme1.xml'
const at = { x: 914400, y: 914400, cx: 1828800, cy: 914400 }

/** Puts defaults in the theme, in the place of those it has; none leaves the empty list of a new deck. */
function keep(opened: OpenedPptx, defaults: string): void {
  const theme = opened.archive
    .readText(THEME)!
    .replace(/<a:objectDefaults>[\s\S]*<\/a:objectDefaults>|<a:objectDefaults\/>/, '')
    .replace(
      '</a:themeElements>',
      `$&${defaults ? `<a:objectDefaults>${defaults}</a:objectDefaults>` : '<a:objectDefaults/>'}`,
    )
  opened.archive.entries.set(THEME, Buffer.from(theme, 'utf8'))
}

async function deck(defaults = ''): Promise<OpenedPptx> {
  const opened = await openPptx(await createBlankPptx())
  keep(opened, defaults)
  return opened
}

const insert = (opened: OpenedPptx, kind: string, o: Partial<NewObject> = {}): TextElement =>
  insertObject(opened, opened.deck.slides[0]!, { kind, offset: at, ...o }) as TextElement

/** What the file says of an object, without its name, its place and the language of its mark. */
const looks = (el: SlideElement): string =>
  el.anchor.originalXml
    .replace(/<p:nvSpPr>[\s\S]*?<\/p:nvSpPr>|<p:nvCxnSpPr>[\s\S]*?<\/p:nvCxnSpPr>/, '')
    .replace(/<a:xfrm[\s\S]*?<\/a:xfrm>/, '')
    .replace(/ (?:lang|altLang)="[^"]*"/g, '')

const defaults = (opened: OpenedPptx): string =>
  /<a:objectDefaults>([\s\S]*)<\/a:objectDefaults>/.exec(opened.archive.readText(THEME)!)?.[1] ?? ''

const style = (p: 'a' | 'p', ln: string, shade: string, fill: number, font: string): string =>
  `<${p}:style><a:lnRef idx="${ln}"><a:schemeClr val="accent1"${
    shade ? `><a:shade val="${shade}"/></a:schemeClr>` : '/>'
  }</a:lnRef><a:fillRef idx="${fill}"><a:schemeClr val="accent1"/></a:fillRef>` +
  '<a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef>' +
  `<a:fontRef idx="minor"><a:schemeClr val="${font}"/></a:fontRef></${p}:style>`
const geom = (prst: string): string => `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>`
const mark = (rPr = '<a:endParaRPr/>'): string =>
  `<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${rPr}</a:p></p:txBody>`

// Every expected value is what PowerPoint for Windows 16.0 saved for the same deck.
describe('a new object in a deck that keeps no defaults', () => {
  const shape = style('p', '2', '15000', 1, 'lt1')
  const line = style('p', '1', '', 0, 'tx1')

  it('is a shape in the first accent colour with a dark outline and white text in the middle', async () => {
    const opened = await deck()
    const el = insert(opened, 'rect')
    expect(looks(el)).toBe(`<p:sp><p:spPr>${geom('rect')}</p:spPr>${shape}${mark()}</p:sp>`)
    expect(el.fill).toEqual({ type: 'solid', color: '#C43E1C' })
    expect(el.stroke).toBeTruthy()
    expect(el.text).toMatchObject({ anchor: 'middle', autofit: 'none' })
    expect(el.text!.paragraphs[0]).toMatchObject({ align: 'center' })
    expect(el.text!.paragraphs[0]!.runs[0]).toMatchObject({ text: '', color: '#FFFFFF' })
  })

  it('has the colour of slide text where the text does not stay on the fill', async () => {
    const tx1 = '<a:endParaRPr><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:endParaRPr>'
    for (const kind of ['donut', 'chevron', 'frame']) {
      const el = insert(await deck(), kind)
      expect(looks(el)).toBe(`<p:sp><p:spPr>${geom(kind)}</p:spPr>${shape}${mark(tx1)}</p:sp>`)
      expect(el.text!.paragraphs[0]!.runs[0]!.color).toBe('#000000')
    }
  })

  it('is only a line when the shape has no area', async () => {
    const opened = await deck()
    for (const kind of ['leftBrace', 'bracketPair', 'arc'])
      expect(looks(insert(opened, kind))).toBe(
        `<p:sp><p:spPr>${geom(kind)}</p:spPr>${line}${mark()}</p:sp>`,
      )
    expect(looks(insert(opened, 'line'))).toBe(
      `<p:cxnSp><p:spPr>${geom('line')}</p:spPr>${line}</p:cxnSp>`,
    )
    const ends = '<a:headEnd type="triangle"/><a:tailEnd type="triangle"/>'
    const arrow = insert(opened, 'lineArrowDouble')
    expect(looks(arrow)).toBe(
      `<p:cxnSp><p:spPr>${geom('straightConnector1')}<a:ln>${ends}</a:ln></p:spPr>${line}</p:cxnSp>`,
    )
    expect(arrow.stroke).toMatchObject({
      fill: { type: 'solid', color: '#C43E1C' },
      headEnd: { type: 'triangle' },
      tailEnd: { type: 'triangle' },
    })
  })

  it('is a text box that follows its text, across or down', async () => {
    const opened = await deck()
    const box = (wrap: string): string =>
      `<p:sp><p:spPr>${geom('rect')}<a:noFill/></p:spPr><p:txBody><a:bodyPr rtlCol="0" wrap="${wrap}">` +
      '<a:spAutoFit/></a:bodyPr><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>'
    const clicked = insert(opened, 'textbox', { wrap: 'none' })
    expect(looks(clicked)).toBe(box('none'))
    expect(clicked).toMatchObject({ type: 'text', txBox: true, text: { autofit: 'resize' } })
    expect(looks(insert(opened, 'textbox'))).toBe(box('square'))
  })

  it('has a number and a name of its own, and lies where it was drawn', async () => {
    const opened = await deck()
    const first = insert(opened, 'ellipse', { name: 'A & "B"', flipH: true })
    const second = insert(opened, 'rect')
    expect(first.name).toBe('A & "B" 1')
    expect(second.name).toBe('Shape 2')
    expect(first.id).not.toBe(second.id)
    expect(first.transform).toMatchObject({ offset: at, flipH: true, flipV: false })
    expect(opened.deck.slides[0]!.elements.slice(-2)).toEqual([first, second])
    const again = await openPptx(await savePptx(opened))
    expect(again.deck.slides[0]!.elements.at(-2)).toMatchObject({
      name: 'A & "B" 1',
      fill: first.fill,
    })
  })
})

const RPR =
  '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:latin typeface="Arial"/><a:ea typeface="돋움"/>'
const PPR = '<a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:buFont typeface="+mj-lt"/>'
const SP_LOOK =
  '<a:solidFill><a:schemeClr val="accent2"/></a:solidFill><a:ln w="38100"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:ln>'
const LN_LOOK =
  '<a:ln w="50800"><a:solidFill><a:srgbClr val="00AA00"/></a:solidFill><a:prstDash val="dash"/><a:tailEnd type="triangle"/></a:ln>'
const SP_STYLE = style('a', '2', '50000', 1, 'lt1')
const LN_STYLE = style('a', '1', '', 0, 'tx1')
const SP_DEF =
  `<a:spDef><a:spPr>${SP_LOOK}</a:spPr><a:bodyPr lIns="254000" rtlCol="0" anchor="t"/><a:lstStyle>` +
  `<a:defPPr marL="514350" algn="l">${PPR}<a:defRPr sz="3000" b="1" smtClean="0">${RPR}</a:defRPr>` +
  `</a:defPPr></a:lstStyle>${SP_STYLE}</a:spDef>`
const LN_DEF = `<a:lnDef><a:spPr>${LN_LOOK}</a:spPr><a:bodyPr/><a:lstStyle/>${LN_STYLE}</a:lnDef>`
const TX_DEF =
  '<a:txDef><a:spPr><a:noFill/></a:spPr><a:bodyPr wrap="none" lIns="0" rtlCol="0" anchor="b"><a:noAutofit/></a:bodyPr>' +
  '<a:lstStyle><a:defPPr algn="r"><a:defRPr sz="2400" dirty="0"/></a:defPPr></a:lstStyle></a:txDef>'

describe('a new object in a deck that keeps defaults', () => {
  const pStyle = (s: string): string => s.replaceAll('a:style', 'p:style')

  it('is a shape as the theme has it, the format of its text on the paragraph', async () => {
    const el = insert(await deck(SP_DEF), 'rect')
    expect(looks(el)).toBe(
      `<p:sp><p:spPr>${geom('rect')}${SP_LOOK}</p:spPr>${pStyle(SP_STYLE)}` +
        '<p:txBody><a:bodyPr rtlCol="0" anchor="t" lIns="254000"/><a:lstStyle/>' +
        `<a:p><a:pPr algn="l" marL="514350">${PPR}</a:pPr><a:endParaRPr sz="3000" b="1">${RPR}</a:endParaRPr></a:p>` +
        '</p:txBody></p:sp>',
    )
    expect(el.text!.paragraphs[0]!.runs[0]).toMatchObject({
      fontSize: 30,
      bold: true,
      color: '#FF0000',
    })
  })

  it('keeps the text colour the deck asks for in a ring too', async () => {
    const el = insert(await deck(SP_DEF), 'donut')
    expect(el.text!.paragraphs[0]!.runs[0]!.color).toBe('#FF0000')
  })

  it('takes a line, and a brace, from the default line', async () => {
    const opened = await deck(SP_DEF + LN_DEF)
    expect(looks(insert(opened, 'lineBent'))).toBe(
      `<p:cxnSp><p:spPr>${geom('bentConnector3')}${LN_LOOK}</p:spPr>${pStyle(LN_STYLE)}</p:cxnSp>`,
    )
    expect(looks(insert(opened, 'rightBrace'))).toBe(
      `<p:sp><p:spPr>${geom('rightBrace')}${LN_LOOK}</p:spPr>${pStyle(LN_STYLE)}${mark()}</p:sp>`,
    )
    // an arrow of the gallery has its own heads on the deck's line
    expect(insert(opened, 'lineArrowDouble').stroke).toMatchObject({
      width: 50800,
      headEnd: { type: 'triangle' },
      tailEnd: { type: 'triangle' },
    })
  })

  it('takes everything of a text box from the default but how it breaks lines', async () => {
    const opened = await deck(TX_DEF)
    for (const wrap of ['none', 'square'] as const)
      expect(looks(insert(opened, 'textbox', { wrap }))).toBe(
        `<p:sp><p:spPr>${geom('rect')}<a:noFill/></p:spPr><p:txBody>` +
          `<a:bodyPr rtlCol="0" wrap="${wrap}" lIns="0" anchor="b"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
          '<a:p><a:pPr algn="r"/><a:endParaRPr sz="2400"/></a:p></p:txBody></p:sp>',
      )
  })

  it('fills in what a default leaves out, and has no style when the default has none', async () => {
    const only = (body: string): string =>
      `<a:spDef><a:spPr/>${body}<a:lstStyle/>${SP_STYLE}</a:spDef>`
    expect(looks(insert(await deck(only('<a:bodyPr/>')), 'rect'))).toBe(
      `<p:sp><p:spPr>${geom('rect')}</p:spPr>${pStyle(SP_STYLE)}${mark()}</p:sp>`,
    )
    const bare = `<a:spDef><a:spPr>${SP_LOOK}</a:spPr><a:bodyPr/><a:lstStyle/></a:spDef>`
    expect(looks(insert(await deck(bare), 'rect'))).toBe(
      `<p:sp><p:spPr>${geom('rect')}${SP_LOOK}</p:spPr>${mark()}</p:sp>`,
    )
  })

  it('leaves out an extension whose prefix only the theme declares', async () => {
    const ext = '<a:extLst><a:ext uri="{1}"><a14:hiddenLine w="1"/></a:ext></a:extLst>'
    const own = ext.replace('<a14:hiddenLine', '<a14:hiddenLine xmlns:a14="urn:a14"')
    for (const [given, kept] of [
      [ext, ''],
      [own, own],
    ]) {
      const def = `<a:spDef><a:spPr>${SP_LOOK}${given}</a:spPr><a:bodyPr/><a:lstStyle/></a:spDef>`
      expect(looks(insert(await deck(def), 'rect'))).toContain(`${SP_LOOK}${kept}</p:spPr>`)
    }
  })
})

describe('setting the default', () => {
  it('keeps the look of a shape, a line and a text box, each in its place in the theme', async () => {
    const opened = await deck(SP_DEF + LN_DEF + TX_DEF)
    const slide = opened.deck.slides[0]!
    const made = [insert(opened, 'textbox'), insert(opened, 'line'), insert(opened, 'rect')]
    expect(made.map(objectDefaultKind)).toEqual(['textbox', 'line', 'shape'])
    expect(objectDefaultKind(insert(opened, 'leftBrace'))).toBe('shape')
    keep(opened, '')
    for (const el of made) expect(setObjectDefault(opened, slide, el.id)).toBe(true)
    // the same but for the attributes that say nothing of the look, and for their order
    expect(defaults(opened)).toBe(
      SP_DEF.replace(' smtClean="0"', '')
        .replace('lIns="254000" rtlCol="0" anchor="t"', 'rtlCol="0" anchor="t" lIns="254000"')
        .replace('marL="514350" algn="l"', 'algn="l" marL="514350"') +
        LN_DEF +
        TX_DEF.replace(' dirty="0"', '').replace(
          'wrap="none" lIns="0" rtlCol="0" anchor="b"',
          'rtlCol="0" wrap="square" lIns="0" anchor="b"',
        ),
    )
    // and it is what the next ones look like
    expect(looks(insert(opened, 'rect'))).toBe(looks(made[2]!))
    expect(looks(insert(opened, 'line'))).toBe(looks(made[1]!))
  })

  it('takes the format of the first letter, not its link or its language', async () => {
    const opened = await deck()
    const slide = opened.deck.slides[0]!
    const el = insert(opened, 'rect')
    el.anchor.originalXml = el.anchor.originalXml.replace(
      /<a:p>[\s\S]*<\/a:p>/,
      '<a:p><a:pPr lvl="1"/><a:r><a:rPr lang="ko-KR" sz="1200" dirty="0"><a:hlinkClick r:id="rId9"/></a:rPr><a:t>a</a:t></a:r>' +
        '<a:r><a:rPr sz="4000"/><a:t>b</a:t></a:r></a:p>',
    )
    setObjectDefault(opened, slide, el.id)
    expect(defaults(opened)).toContain(
      '<a:lstStyle><a:defPPr algn="l"><a:defRPr sz="1200"/></a:defPPr></a:lstStyle>',
    )
  })

  it('names a picture in the fill from the part it is used in', async () => {
    const opened = await deck()
    const second = duplicateSlide(opened, 0)!
    const { archive } = opened
    const slide = opened.deck.slides[0]!
    archive.entries.set('ppt/media/image9.png', new Uint8Array([1]))
    const rels = 'ppt/slides/_rels/slide1.xml.rels'
    const picture =
      '<Relationship Id="rId77" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image9.png"/>'
    archive.entries.set(
      rels,
      Buffer.from(
        archive.readText(rels)!.replace('</Relationships>', `${picture}</Relationships>`),
      ),
    )
    const el = insert(opened, 'rect')
    const blip = '<a:blipFill><a:blip r:embed="rId77"/><a:stretch/></a:blipFill>'
    el.anchor.originalXml = el.anchor.originalXml.replace('</a:prstGeom>', `</a:prstGeom>${blip}`)
    setObjectDefault(opened, slide, el.id)
    const inTheme = /r:embed="(\w+)"/.exec(defaults(opened))![1]!
    expect(archive.readRels(THEME).get(inTheme)).toMatchObject({ target: '../media/image9.png' })
    // back on the slide it is the relationship the slide already has
    expect(looks(insert(opened, 'rect'))).toContain(blip)

    // another slide gets one of its own, when the object is put there and not before
    const entries = [...archive.entries.parts()]
    const shown = newObject(opened, second, { kind: 'rect', offset: at }) as TextElement
    expect(shown.fill).toMatchObject({ type: 'image', mediaRef: 'ppt/media/image9.png' })
    expect([...archive.entries.parts()]).toEqual(entries)
    expect(second.elements).not.toContain(shown)
    const id = /r:embed="(\w+)"/.exec(
      looks(insertObject(opened, second, { kind: 'rect', offset: at })!),
    )![1]!
    expect(archive.readRels(second.path).get(id)).toMatchObject({ target: '../media/image9.png' })
  })

  it('lets go of a picture that is not in the file', async () => {
    const opened = await deck(
      '<a:spDef><a:spPr><a:blipFill><a:blip r:link="rId5"/></a:blipFill></a:spPr><a:bodyPr/><a:lstStyle/></a:spDef>',
    )
    expect(looks(insert(opened, 'rect'))).toContain('<a:blipFill><a:blip/></a:blipFill>')
  })

  it('writes the defaults a theme has no place for yet', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(opened.archive.readText(THEME)).not.toContain('objectDefaults')
    const el = insert(opened, 'line')
    expect(setObjectDefault(opened, opened.deck.slides[0]!, el.id)).toBe(true)
    expect(opened.archive.readText(THEME)).toContain(
      '</a:themeElements><a:objectDefaults><a:lnDef><a:spPr/><a:bodyPr/><a:lstStyle/>',
    )
  })

  it('goes for a master and its layouts as for its slides', async () => {
    const opened = await deck(SP_DEF)
    for (const path of ['ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml']) {
      const part = parseMasterPart(opened.archive, path)!
      const el = insertObject(opened, part, { kind: 'rect', offset: at })!
      expect(looks(el)).toContain(SP_LOOK)
      expect(part.elements.at(-1)).toBe(el)
    }
  })

  it('is not for what new objects cannot look like', async () => {
    const opened = await deck()
    const slide = opened.deck.slides[0]!
    expect(setObjectDefault(opened, slide, 'nothing')).toBe(false)
    expect(objectDefaultKind({ type: 'picture' } as SlideElement)).toBeNull()
  })
})
