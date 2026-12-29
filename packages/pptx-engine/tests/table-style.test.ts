import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { parseSlide } from '../src/parse'
import {
  BUILTIN_TABLE_STYLES,
  builtinTableStyleDefinition,
  resolveTableStyle,
} from '../src/table-style'
import type { Theme } from '../src/theme'

const theme = {
  colors: {
    dk1: '#000000',
    lt1: '#FFFFFF',
    accent1: '#4472C4',
    accent2: '#ED7D31',
  },
} as unknown as Theme

const MEDIUM2_A1 = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}'

function tableSlideXml(tblPrAttrs: string, styleId: string): string {
  const tc = (t: string) =>
    `<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`
  return (
    '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="T"/></p:nvGraphicFramePr>' +
    '<p:xfrm><a:off x="0" y="0"/><a:ext cx="3657600" cy="2743200"/></p:xfrm>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>' +
    `<a:tblPr ${tblPrAttrs}><a:tableStyleId>${styleId}</a:tableStyleId></a:tblPr>` +
    '<a:tblGrid><a:gridCol w="1828800"/><a:gridCol w="1828800"/></a:tblGrid>' +
    `<a:tr h="914400">${tc('H1')}${tc('H2')}</a:tr>` +
    `<a:tr h="914400">${tc('A1')}${tc('A2')}</a:tr>` +
    `<a:tr h="914400">${tc('B1')}${tc('B2')}</a:tr>` +
    '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>' +
    '</p:spTree></p:cSld></p:sld>'
  )
}

describe('built-in table style Medium Style 2 (PowerPoint default)', () => {
  const slide = parseSlide({
    path: 'ppt/slides/slide1.xml',
    slideXml: tableSlideXml('firstRow="1" bandRow="1"', MEDIUM2_A1),
    ctx: { theme },
  })
  const tbl = slide.elements[0] as any

  it('header row: solid accent1 fill + bold white text', () => {
    const h = tbl.rows[0][0]
    expect(h.fill).toEqual({ type: 'solid', color: '#4472C4' })
    const run = h.text.paragraphs[0].runs[0]
    expect(run.bold).toBe(true)
    expect(run.color).toBe('#FFFFFF')
  })

  it('banded rows: odd data rows 40% tint, even 20% tint (wholeTbl)', () => {
    // the tints of #4472C4 as PowerPoint draws them
    expect(tbl.rows[1][0].fill.color).toBe('#CFD5EA')
    expect(tbl.rows[2][0].fill.color).toBe('#E9EBF5')
  })

  it('inner separator lines + outer border: lt1 white lines (last-row bottom edge comes from the outer border)', () => {
    expect(tbl.rows[0][0].borders.b.fill.color).toBe('#FFFFFF')
    expect(tbl.rows[0][0].borders.r.fill.color).toBe('#FFFFFF')
    expect(tbl.rows[2][0].borders.b.fill.color).toBe('#FFFFFF')
    expect(tbl.rows[0][1].borders.r.fill.color).toBe('#FFFFFF')
    expect(tbl.rows[0][0].borders.t.fill.color).toBe('#FFFFFF')
    expect(tbl.rows[0][0].borders.l.fill.color).toBe('#FFFFFF')
  })

  it('draws the line under the header three points thick, whichever cell is asked', () => {
    expect(tbl.rows[0][0].borders.b.width).toBe(38100)
    expect(tbl.rows[1][0].borders.t.width).toBe(38100)
    expect(tbl.rows[1][0].borders.b.width).toBe(12700)
  })

  it('data row text not bold, color dk1', () => {
    const run = tbl.rows[1][0].text.paragraphs[0].runs[0]
    expect(run.bold).toBe(false)
    expect(run.color).toBe('#000000')
  })

  it('explicit <a:noFill/> on tcPr overrides the style fill (cell stays transparent)', () => {
    const slide2 = parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml: tableSlideXml('firstRow="1" bandRow="1"', MEDIUM2_A1).replace(
        /<a:tcPr\/>/,
        '<a:tcPr><a:noFill/></a:tcPr>',
      ),
      ctx: { theme },
    })
    const t2 = slide2.elements[0] as any
    expect(t2.rows[0][0].fill).toBeUndefined()
    // Remaining cells keep the style fill
    expect(t2.rows[0][1].fill).toEqual({ type: 'solid', color: '#4472C4' })
  })

  it('explicit <a:noFill/> cell edges switch the style lines off, for the neighbour too', () => {
    const edges = ['L', 'R', 'T'].map((e) => `<a:ln${e} w="12700"><a:noFill/></a:ln${e}>`).join('')
    const slide2 = parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml: tableSlideXml('firstRow="1"', '{5940675A-B579-460E-94D1-54222C63F5DA}').replace(
        /<a:tcPr\/>/,
        `<a:tcPr>${edges}</a:tcPr>`,
      ),
      ctx: { theme },
    })
    const t2 = slide2.elements[0] as any
    expect(Object.keys(t2.rows[0][0].borders)).toEqual(['b'])
    expect(t2.rows[0][0].borders.b.fill.color).toBe('#000000')
    expect(Object.keys(t2.rows[0][1].borders).sort()).toEqual(['b', 'r', 't'])
    expect(t2.lines.v[0][1]).toBeUndefined()
  })

  it('tblPr "true"/"True" flags enable header and banding like "1"', () => {
    const slide2 = parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml: tableSlideXml('firstRow="true" bandRow="True"', MEDIUM2_A1),
      ctx: { theme },
    })
    const t2 = slide2.elements[0] as any
    expect(t2.rows[0][0].fill).toEqual({ type: 'solid', color: '#4472C4' })
    expect(t2.rows[1][0].fill.color).toBe('#CFD5EA')
    expect(t2.rows[2][0].fill.color).toBe('#E9EBF5')
  })

  it('tblPr rtl="1" is parsed onto the table element', () => {
    const slide2 = parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml: tableSlideXml('rtl="1" firstRow="1"', MEDIUM2_A1),
      ctx: { theme },
    })
    expect((slide2.elements[0] as any).rtl).toBe(true)
    expect((slide.elements[0] as any).rtl).toBeUndefined()
  })
})

describe('tableStyles.xml custom styles', () => {
  const xml =
    '<?xml version="1.0"?><a:tblStyleLst xmlns:a="a" def="{X}">' +
    '<a:tblStyle styleId="{X}" styleName="Custom">' +
    '<a:wholeTbl><a:tcTxStyle><a:schemeClr val="dk1"/></a:tcTxStyle>' +
    '<a:tcStyle><a:fill><a:solidFill><a:srgbClr val="EEEEEE"/></a:solidFill></a:fill></a:tcStyle></a:wholeTbl>' +
    '<a:firstRow><a:tcTxStyle b="on"><a:schemeClr val="lt1"/></a:tcTxStyle>' +
    '<a:tcStyle><a:fill><a:solidFill><a:srgbClr val="AA0000"/></a:solidFill></a:fill></a:tcStyle></a:firstRow>' +
    '</a:tblStyle></a:tblStyleLst>'

  it('parses wholeTbl/firstRow fill and text styles', () => {
    const def = resolveTableStyle('{X}', xml, theme)!
    expect(def.wholeTbl?.fill).toEqual({ type: 'solid', color: '#EEEEEE' })
    expect(def.wholeTbl?.textColor).toBe('#000000')
    expect(def.firstRow?.fill).toEqual({ type: 'solid', color: '#AA0000' })
    expect(def.firstRow?.bold).toBe(true)
    expect(def.firstRow?.textColor).toBe('#FFFFFF')
  })

  it('tint on a part fill blends in linear gamma (PPT semantics, prod_043 pixel-verified)', () => {
    const tinted =
      '<?xml version="1.0"?><a:tblStyleLst xmlns:a="a" def="{T}">' +
      '<a:tblStyle styleId="{T}" styleName="Tinted">' +
      '<a:wholeTbl><a:tcStyle><a:fill><a:solidFill>' +
      '<a:schemeClr val="accent1"><a:tint val="20000"/></a:schemeClr>' +
      '</a:solidFill></a:fill></a:tcStyle></a:wholeTbl>' +
      '</a:tblStyle></a:tblStyleLst>'
    const def = resolveTableStyle('{T}', tinted, theme)!
    // straight-sRGB mixing would give #DBE3F3; linear gives the lighter #E9EBF5
    expect(def.wholeTbl?.fill).toEqual({ type: 'solid', color: '#E9EBF5' })
  })

  it('unknown styleId that is not built-in → undefined (stays unstyled)', () => {
    expect(resolveTableStyle('{DEAD-BEEF}', xml, theme)).toBeUndefined()
    expect(resolveTableStyle(undefined, xml, theme)).toBeUndefined()
  })

  it('a built-in id missing from a populated part still resolves from the gallery', () => {
    // PowerPoint draws Light Style 1 - Accent 3 banding next to a one-entry part (prod
    // deck); the earlier "unstyled" reading came from cells with an explicit <a:noFill/>
    expect(resolveTableStyle(MEDIUM2_A1, xml, theme)?.firstRow?.fill).toEqual({
      type: 'solid',
      color: '#4472C4',
    })
    const emptyPart = `<?xml version="1.0"?><a:tblStyleLst xmlns:a="a" def="${MEDIUM2_A1}"/>`
    expect(resolveTableStyle(MEDIUM2_A1, emptyPart, theme)?.firstRow?.fill).toEqual({
      type: 'solid',
      color: '#4472C4',
    })
    expect(resolveTableStyle(MEDIUM2_A1, undefined, theme)?.firstRow?.fill).toEqual({
      type: 'solid',
      color: '#4472C4',
    })
  })

  it('tblBg fillRef + alpha band fills + lnRef borders (bnc480256)', () => {
    const themed = {
      ...theme,
      fillStyles: [
        {},
        {},
        { 'a:gradFill': {} }, // placeholder; parse.ts instantiates the ref, table-style only records it
      ],
      lnStyles: [
        { 'a:ln': { '@_w': '25400', 'a:solidFill': { 'a:schemeClr': { '@_val': 'phClr' } } } },
      ],
    } as unknown as Theme
    const bgXml =
      '<?xml version="1.0"?><a:tblStyleLst xmlns:a="a" def="{Y}">' +
      '<a:tblStyle styleId="{Y}" styleName="Bg">' +
      '<a:tblBg><a:fillRef idx="3"><a:schemeClr val="accent1"/></a:fillRef></a:tblBg>' +
      '<a:wholeTbl><a:tcStyle><a:tcBdr>' +
      '<a:insideH><a:lnRef idx="1"><a:schemeClr val="accent1"><a:tint val="50000"/></a:schemeClr></a:lnRef></a:insideH>' +
      '<a:insideV><a:ln><a:noFill/></a:ln></a:insideV>' +
      '</a:tcBdr><a:fill><a:noFill/></a:fill></a:tcStyle></a:wholeTbl>' +
      '<a:band1H><a:tcStyle><a:tcBdr/><a:fill><a:solidFill>' +
      '<a:schemeClr val="lt1"><a:alpha val="20000"/></a:schemeClr>' +
      '</a:solidFill></a:fill></a:tcStyle></a:band1H>' +
      '</a:tblStyle></a:tblStyleLst>'
    const def = resolveTableStyle('{Y}', bgXml, themed)!
    expect(def.tblBgRef).toEqual({ idx: 3, phClr: '#4472C4' })
    // alpha 20% → #RRGGBBAA suffix (composites over tblBg at render time)
    expect(def.band1H?.fill).toEqual({ type: 'solid', color: '#FFFFFF33' })
    // lnRef: phClr from the ref child (tint 50% of accent1 in linear gamma, PPT semantics),
    // width from the theme lnStyle template
    const lines = def.wholeTbl!.lines!
    expect(lines.insideH).toEqual({ fill: { type: 'solid', color: '#C0C9E4' }, width: 25400 })
    // explicit <a:ln><a:noFill/> → no inside-vertical line, whatever is under it
    expect(lines.insideV).toBeNull()
    expect(def.wholeTbl?.fill).toEqual({ type: 'none' })
  })
})

describe('the 74 styles of the gallery', () => {
  const solid = (color: string) => ({ type: 'solid', color })
  const style = (name: string) =>
    resolveTableStyle(BUILTIN_TABLE_STYLES.find((s) => s.name === name)!.id, undefined, theme)!

  it('are defined letter for letter as PowerPoint for Windows writes them into a deck', () => {
    const bodies = BUILTIN_TABLE_STYLES.map((s) =>
      builtinTableStyleDefinition(s.id)!.replace(/^<a:tblStyle [^>]*>|<\/a:tblStyle>$/g, ''),
    )
    expect(bodies).toHaveLength(74)
    expect(createHash('sha256').update(bodies.join('\n')).digest('hex')).toBe(
      'adbe5c3fc27254a2d3ff6543347f7fe74079bf76584615127b8208a646147a25',
    )
  })

  it('Light Style 1 - Accent 1: lines above, below and under the header, bands of a fifth', () => {
    const def = style('Light Style 1 - Accent 1')
    expect(def.wholeTbl?.fill).toEqual({ type: 'none' })
    expect(def.firstRow?.bold).toBe(true)
    expect(def.band1H?.fill).toEqual(solid('#4472C433'))
    expect(def.firstRow?.lines?.b?.fill).toEqual(solid('#4472C4'))
    expect(def.wholeTbl?.lines).toMatchObject({ l: null, r: null, t: { width: 12700 } })
  })

  it('Dark Style 1 - Accent 1: the accent itself, darker bands and side columns behind a line', () => {
    const def = style('Dark Style 1 - Accent 1')
    expect(def.wholeTbl?.fill).toEqual(solid('#4472C4'))
    expect(def.wholeTbl?.textColor).toBe('#FFFFFF')
    expect(def.firstRow?.fill).toEqual(solid('#000000'))
    expect(def.firstCol?.lines).toEqual({ r: { fill: solid('#FFFFFF'), width: 25400 } })
    expect(def.nwCell?.lines).toEqual({ r: null })
  })

  it('Dark Style 2 - Accent 1/Accent 2: the header has the second accent, a double line the total', () => {
    const def = style('Dark Style 2 - Accent 1/Accent 2')
    expect(def.firstRow?.fill).toEqual(solid('#ED7D31'))
    expect(def.lastRow?.lines?.t).toEqual({
      fill: solid('#000000'),
      width: 50800,
      compound: 'dbl',
    })
  })

  it('Light Style 2 - Accent 1: the header is filled the way the theme fills', () => {
    expect(style('Light Style 2 - Accent 1').firstRow?.fillRef).toEqual({
      idx: 1,
      phClr: '#4472C4',
    })
  })

  it('No Style: with a grid all around, without one nothing', () => {
    const line = { fill: solid('#000000'), width: 12700 }
    expect(style('No Style, Table Grid').wholeTbl?.lines).toEqual({
      l: line,
      r: line,
      t: line,
      b: line,
      insideH: line,
      insideV: line,
    })
    expect(Object.values(style('No Style, No Grid').wholeTbl!.lines!)).toEqual(Array(6).fill(null))
    // the made-up id this app used to write
    expect(resolveTableStyle('{2D5ABB26-0587-4C30-8999-92F81FD0307D}', undefined, theme)).toEqual(
      {},
    )
  })
})

describe('table-style fontRef drives cell text fonts', () => {
  const jpTheme = {
    ...theme,
    minorFont: 'Arial',
    minorScriptFonts: { Jpan: '\uff2d\uff33 \uff30\u30b4\u30b7\u30c3\u30af' },
  } as unknown as Theme
  const cell = (rPr: string, t: string) =>
    `<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:rPr ${rPr}/><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`
  const slide = parseSlide({
    path: 'ppt/slides/slide1.xml',
    slideXml:
      '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="T"/></p:nvGraphicFramePr>' +
      '<p:xfrm><a:off x="0" y="0"/><a:ext cx="3657600" cy="914400"/></p:xfrm>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>' +
      `<a:tblPr firstRow="1"><a:tableStyleId>${MEDIUM2_A1}</a:tableStyleId></a:tblPr>` +
      '<a:tblGrid><a:gridCol w="1828800"/><a:gridCol w="1828800"/></a:tblGrid>' +
      `<a:tr h="914400">${cell('lang="ja-JP" altLang="en-US"', '\u30db\u30eb\u30e2\u30f3')}${cell('lang="en-US"', 'LEP')}</a:tr>` +
      '</a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>',
    ctx: {
      theme: jpTheme,
      // a Latin <a:ea> default (Google Slides / Mac decks) ranks below the table style
      defaultTextStyle: { levels: [{ latinFont: 'Georgia', eaFont: 'Arial' }] },
    },
  })
  const runs = (c: number) => (slide.elements[0] as any).rows[0][c].text.paragraphs[0].runs

  it('ja-JP kana re-resolve +mn-ea to the theme Jpan font over the default Latin <a:ea>', () => {
    expect(runs(0)[0].fontFamily).toBe('\uff2d\uff33 \uff30\u30b4\u30b7\u30c3\u30af')
  })

  it('Latin text takes the minor Latin font', () => {
    expect(runs(1)[0].fontFamily).toBe('Arial')
  })

  it('an explicit <a:font> in a deck-defined tcTxStyle wins over the ref', () => {
    const xml =
      '<a:tblStyleLst xmlns:a="a" def="{X}"><a:tblStyle styleId="{X}" styleName="x"><a:wholeTbl>' +
      '<a:tcTxStyle><a:font><a:latin typeface="Calibri"/><a:ea typeface="Meiryo"/></a:font>' +
      '<a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef></a:tcTxStyle></a:wholeTbl></a:tblStyle></a:tblStyleLst>'
    const def = resolveTableStyle('{X}', xml, jpTheme)
    expect(def?.wholeTbl).toMatchObject({
      fontRef: 'minor',
      font: { latin: 'Calibri', ea: 'Meiryo' },
    })
    const s = parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml:
        '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
        '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="T"/></p:nvGraphicFramePr>' +
        '<p:xfrm><a:off x="0" y="0"/><a:ext cx="3657600" cy="914400"/></p:xfrm>' +
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>' +
        '<a:tblPr><a:tableStyleId>{X}</a:tableStyleId></a:tblPr>' +
        '<a:tblGrid><a:gridCol w="1828800"/><a:gridCol w="1828800"/></a:tblGrid>' +
        `<a:tr h="914400">${cell('lang="ja-JP" altLang="en-US"', '\u30db\u30eb')}${cell('lang="en-US"', 'LEP')}</a:tr>` +
        '</a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>',
      ctx: { theme: jpTheme, tableStyles: xml },
    })
    const row = (s.elements[0] as any).rows[0]
    expect(row[0].text.paragraphs[0].runs[0].fontFamily).toBe('Meiryo')
    expect(row[1].text.paragraphs[0].runs[0].fontFamily).toBe('Calibri')
  })
})
