// @vitest-environment node
// A Word document's PDF, in a real Chromium: the page view is laid out, every page goes in as a
// picture and PDFium reads the text over it. What nobody can see on a page (white, hidden or covered
// text, text of the neighboring pages, specks, comments) must not be there. The page view itself
// does hold most of it, which each of these tests checks first.
// Skipped without Playwright's Chromium.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  buildDocx,
  type BuildDocxOptions,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { BASE64, pageScript, pdfReader } from './helpers/pdfInChromium'

const KEEP = process.env.DOCX_PDF_OUT

const ENTRY = `
import { exportDocxPdf } from './src/renderer/editors/docx/pdf/exportDocxPdf'
import { openPages } from './src/renderer/editors/docx/pdf/pageSource'
import { announcePages } from './src/renderer/editors/docx/page/pagesOnScreen'
import { parseDocxForRead } from './src/renderer/editors/docx/read/parse'
${BASE64}
window.docxPdf = async (file, onScreen) => {
  const parsed = await parseDocxForRead(Uint8Array.from(atob(file), (char) => char.charCodeAt(0)))
  let asked = 0
  const given = async () => { asked += 1; return parsed }
  const made = await openPages(async () => parsed, 'ko')
  const held = made.pages.map((page) => page.textContent)
  const screen = onScreen ? announcePages() : null
  if (screen) screen.shows(made)
  else made.dispose()
  const pieces = []
  const progress = []
  const result = await exportDocxPdf({
    parsed: given, embeddedFonts: parsed.embeddedFonts, lang: 'ko',
    write: async (bytes) => { pieces.push(bytes.slice()) },
    onProgress: (done, total) => { progress.push(done + '/' + total) },
  })
  if (screen) { screen.gone(); made.dispose() }
  const pdf = base64(new Uint8Array(await new Blob(pieces).arrayBuffer()))
  return { ...result, pdf, held, asked, progress, left: document.querySelectorAll('.m-docx-page-scope').length }
}
`

interface Made {
  readonly pdf: string
  readonly pageCount: number
  readonly lost: number
  /** All the text each page of the page view holds, seen or not. */
  readonly held: readonly string[]
  /** How often the export asked for the document to lay it out itself. */
  readonly asked: number
  readonly progress: readonly string[]
  /** Page views and stages still in the document afterwards. */
  readonly left: number
}

declare global {
  interface Window {
    docxPdf(file: string, onScreen: boolean): Promise<Made>
  }
}

const run = (text: string, properties = '') =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const paragraph = (inner: string, properties = '') =>
  `<w:p><w:pPr>${properties}</w:pPr>${inner}</w:p>`
const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'

const WPS =
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'

/** A filled shape over the text of its paragraph, sizes in EMU. */
const cover = (width: number, height: number, fill: string) =>
  `<w:r><w:drawing ${WPS}><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" ` +
  'relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="column"><wp:posOffset>-100000</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>-50000</wp:posOffset></wp:positionV>' +
  `<wp:extent cx="${width}" cy="${height}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
  '<wp:docPr id="7" name="cover"/><wp:cNvGraphicFramePr/><a:graphic>' +
  '<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/>' +
  `<a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>` +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'

const cell = (inner: string, properties = '') =>
  `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${properties}</w:tcPr>${inner}</w:tc>`
const BORDERS = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
  .map((side) => `<w:${side} w:val="single" w:sz="8" w:color="000000"/>`)
  .join('')
const table = (rows: string) =>
  `<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/><w:tblBorders>${BORDERS}</w:tblBorders></w:tblPr>` +
  `<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>${rows}</w:tbl>`

const RELATED = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const COMMENTS = {
  extraRels: `<Relationship Id="rId70" Type="${RELATED}/comments" Target="comments.xml"/>`,
  extraParts: [
    {
      path: 'word/comments.xml',
      contentType: `${WML}.comments+xml`,
      xml:
        `<w:comments ${W}><w:comment w:id="0" w:author="검토자이름" w:date="2026-01-01T00:00:00Z">` +
        '<w:p><w:r><w:t>메모비밀</w:t></w:r></w:p></w:comment></w:comments>',
    },
  ],
}

const SECRETS: BuildDocxOptions = {
  ...COMMENTS,
  withNumbering: true,
  headerXml: '<w:p><w:r><w:t>머리말글</w:t></w:r></w:p>',
  bodyXml: [
    paragraph(run('보이는 첫 문단')),
    paragraph(run('흰앞 ') + run('백색병정', '<w:color w:val="FFFFFF"/>')),
    paragraph(run('숨김앞 ') + run('숨김비밀', '<w:vanish/>')),
    paragraph(run('깨알앞 ') + run('티끌우주', '<w:sz w:val="2"/>')),
    paragraph(run('가린무언') + cover(1_800_000, 400_000, '70AD47')),
    paragraph(''),
    paragraph(
      '<w:commentRangeStart w:id="0"/>' +
        run('메모대상') +
        '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>',
    ),
    paragraph(
      `<w:ins w:id="1" w:author="검토자이름" w:date="2026-01-01T00:00:00Z">${run('넣은글')}</w:ins>`,
    ),
    table(
      `<w:tr><w:trPr><w:trHeight w:val="400" w:hRule="exact"/></w:trPr>${cell(
        paragraph(run('칸첫줄')) + paragraph(run('셋째')) + paragraph(run('끊긴밧꼬')),
      )}${cell(
        paragraph(run('위장카멜', '<w:color w:val="203864"/>')),
        '<w:shd w:val="clear" w:fill="203864"/>',
      )}</w:tr>`,
    ),
    PAGE_BREAK,
    paragraph(run('둘째쪽글')),
  ].join(''),
}

/** Any address outside the page, asked for by anything in it. */
const requests: string[] = []

describe.skipIf(!existsSync(chromium.executablePath()))('a Word PDF', { timeout: 60_000 }, () => {
  let browser: Browser
  let page: Page
  let read: Awaited<ReturnType<typeof pdfReader>>

  beforeAll(async () => {
    const [script, reader, started] = await Promise.all([
      pageScript(ENTRY),
      pdfReader(),
      chromium.launch(),
    ])
    read = reader
    browser = started
    page = await browser.newPage()
    await page.route('**/*', (route) => {
      requests.push(route.request().url())
      return route.fulfill({ body: '<!doctype html><body></body>', contentType: 'text/html' })
    })
    await page.goto('http://word.test/')
    const styles = join(__dirname, '../src/renderer/editors/docx/page/page.css')
    await page.addStyleTag({
      content: `*{box-sizing:border-box}${readFileSync(styles, 'utf8')}`,
    })
    await page.addScriptTag({ content: script })
  }, 60_000)

  afterAll(async () => {
    await browser?.close()
  })

  async function made(name: string, document: BuildDocxOptions, onScreen = false) {
    const file = Buffer.from(await buildDocx(document)).toString('base64')
    const result = await page.evaluate(([bytes, shown]) => window.docxPdf(bytes, shown), [
      file,
      onScreen,
    ] as const)
    const bytes = new Uint8Array(Buffer.from(result.pdf, 'base64'))
    if (KEEP) {
      mkdirSync(KEEP, { recursive: true })
      writeFileSync(join(KEEP, `${name}.pdf`), bytes)
    }
    return { ...result, ...read(bytes) }
  }

  /** Pixels of a page `test` says yes to. */
  const count = (
    { pixels }: { readonly pixels: Uint8Array },
    test: (red: number, green: number, blue: number) => boolean,
  ) => {
    let found = 0
    for (let at = 0; at < pixels.length; at += 4)
      if (test(pixels[at + 2]!, pixels[at + 1]!, pixels[at]!)) found += 1
    return found
  }

  describe('of text nobody can see', () => {
    let pdf: Awaited<ReturnType<typeof made>>
    beforeAll(async () => {
      pdf = await made('secrets', SECRETS)
    }, 60_000)

    it('has the text that can be seen, page by page', () => {
      expect(pdf.pageCount).toBe(2)
      const seen = ['보이는 첫 문단', '흰앞', '숨김앞', '깨알앞', '메모대상', '넣은글', '칸첫줄']
      for (const text of seen) expect(pdf.texts[0]).toContain(text)
      for (const text of pdf.texts) expect(text).toContain('머리말글')
      expect(pdf.texts[1]).toContain('둘째쪽글')
      expect(pdf.lost).toBe(0)
    })

    it.each([
      ['white text', '백색병정'],
      ['text under a shape', '가린무언'],
      ['text of one point', '티끌우주'],
      ['text cut off by its row', '끊긴밧꼬'],
      ['text in the color of its cell', '위장카멜'],
    ])('leaves out %s', (_, secret) => {
      expect(pdf.held[0]).toContain(secret)
      for (const text of pdf.texts) for (const char of secret) expect(text).not.toContain(char)
    })

    it('leaves out hidden text and what comments say and who wrote them', () => {
      expect(pdf.held[0]).toContain('숨김비밀')
      const all = pdf.texts.join('\n')
      for (const secret of ['숨김비밀', '메모비밀', '검토자이름']) expect(all).not.toContain(secret)
      // The names are not in the file in any other way either.
      const raw = Buffer.from(pdf.pdf, 'base64').toString('latin1')
      expect(raw).not.toContain(Buffer.from('검토자이름').toString('latin1'))
    })

    it('leaves out the neighbors of a page, which the page view keeps outside its window', () => {
      expect(pdf.held[1]).toContain('보이는 첫 문단')
      expect(pdf.texts[1]).not.toContain('보이는')
      expect(pdf.texts[1]).not.toContain('칸첫줄')
      expect(pdf.held[0]).toContain('둘째쪽글')
      expect(pdf.texts[0]).not.toContain('둘째쪽글')
    })
  })

  it('shows a comment nowhere on the page: no color under the text it is about', async () => {
    const pdf = await made('comment', {
      ...COMMENTS,
      bodyXml: paragraph(
        `<w:commentRangeStart w:id="0"/>${run('메모대상')}<w:commentRangeEnd w:id="0"/>` +
          '<w:r><w:commentReference w:id="0"/></w:r>',
      ),
    })
    expect(pdf.texts[0]?.trim()).toBe('메모대상')
    const colored = (red: number, green: number, blue: number) =>
      Math.max(red, green, blue) - Math.min(red, green, blue) > 24
    expect(count(pdf.pages[0]!, colored)).toBe(0)
  })

  it('has headers, notes, marks of lists, tables, pictures and a watermark', async () => {
    const pdf = await made('parts', {
      numberingXml:
        `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/>` +
        '<w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>' +
        '<w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
      withImage: true,
      headerXml:
        '<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" type="#_x0000_t136" ' +
        'style="position:absolute;width:300pt;height:100pt;rotation:315;z-index:-251" ' +
        'fillcolor="#0000FF" stroked="f"><v:textpath string="대외비"/></v:shape></w:pict></w:r></w:p>',
      footerXml:
        '<w:p><w:r><w:t xml:space="preserve">꼬리말 </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
        '<w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
      extraRels: `<Relationship Id="rId71" Type="${RELATED}/footnotes" Target="footnotes.xml"/>`,
      extraParts: [
        {
          path: 'word/footnotes.xml',
          contentType: `${WML}.footnotes+xml`,
          xml: `<w:footnotes ${W}><w:footnote w:id="2"><w:p><w:r><w:t>각주글</w:t></w:r></w:p></w:footnote></w:footnotes>`,
        },
      ],
      bodyXml: [
        paragraph(run('각주자리') + '<w:r><w:footnoteReference w:id="2"/></w:r>'),
        ...['하나', '둘'].map((text) =>
          paragraph(
            run(`번호${text}`),
            '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>',
          ),
        ),
        table(`<w:tr>${cell(paragraph(run('왼칸')))}${cell(paragraph(run('오른칸')))}</w:tr>`),
        '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><a:graphic>' +
          '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
          '<pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic></a:graphicData>' +
          '</a:graphic></wp:inline></w:drawing></w:r></w:p>',
      ].join(''),
    })
    const text = pdf.texts[0] as string
    for (const part of ['각주자리', '각주글', '왼칸', '오른칸', '꼬리말 1'])
      expect(text).toContain(part)
    expect(text).toMatch(/1\.\s*번호하나\s+2\.\s*번호둘/u)
    const [first] = pdf.pages
    // The one-inch picture is light green, with some of the blue watermark over or under it.
    const green = count(first!, (r, g, b) => g > 230 && r < 170 && b < 170)
    expect(green).toBeGreaterThan(72 * 72 * 0.6)
    expect(green).toBeLessThan(72 * 72 * 1.05)
    expect(count(first!, (r, g, b) => b > 150 && r < 90 && g < 90)).toBeGreaterThan(1000)
    expect(text).toContain('대외비')
    expect(pdf.lost).toBe(0)
  })

  it('has every page in its own size', async () => {
    const section = (width: number, height: number, turned = '') =>
      `<w:sectPr><w:pgSz w:w="${width}" w:h="${height}"${turned}/>` +
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
    const pdf = await made('sizes', {
      bodyXml:
        paragraph(run('세로쪽')) +
        `<w:p><w:pPr>${section(11906, 16838)}</w:pPr></w:p>` +
        paragraph(run('가로쪽')),
      sectPrXml: section(16838, 11906, ' w:orient="landscape"'),
    })
    expect(pdf.texts.map((text) => text.trim())).toEqual(['세로쪽', '가로쪽'])
    const sizes = pdf.pages.map(({ width, height }) => [width, height])
    for (const [index, wanted] of [
      [595, 842],
      [842, 595],
    ].entries())
      for (const side of [0, 1])
        expect(Math.abs(sizes[index]![side]! - wanted[side]!)).toBeLessThanOrEqual(1)
    expect(pdf.progress).toEqual(['1/2', '2/2'])
  })

  it('counts what it cannot put in', async () => {
    const pdf = await made('lost', {
      bodyXml: paragraph(run('강조점', '<w:em w:val="dot"/>') + run(' 보통')),
    })
    expect(pdf.lost).toBe(1)
    expect(pdf.texts[0]).toContain('강조점 보통')
  })

  it('takes the pages on the screen, and leaves nothing behind in either way', async () => {
    const document = { bodyXml: paragraph(run('화면의 쪽')) }
    const shown = await made('shown', document, true)
    expect(shown).toMatchObject({ asked: 0, left: 0 })
    const aside = await made('aside', document)
    expect(aside).toMatchObject({ asked: 1, left: 0 })
    expect(shown.texts).toEqual(aside.texts)
    expect(Buffer.from(shown.pages[0]!.pixels).equals(aside.pages[0]!.pixels)).toBe(true)
  })

  it('asks no address a document names', async () => {
    const outside = (id: string, type: string, path: string) =>
      `<Relationship Id="${id}" Type="${RELATED}/${type}" Target="http://outside.test/${path}" TargetMode="External"/>`
    const picture = (id: string) =>
      '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><a:graphic>' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
      `<pic:blipFill><a:blip r:link="${id}"/></pic:blipFill></pic:pic></a:graphicData>` +
      '</a:graphic></wp:inline></w:drawing></w:r></w:p>'
    const pdf = await made('outside', {
      extraRels: outside('rId80', 'image', 'a.png') + outside('rId81', 'hyperlink', 'page'),
      headerXml: picture('rId82'),
      headerRelsXml: outside('rId82', 'image', 'b.png'),
      bodyXml:
        paragraph(run('밖의 그림')) +
        picture('rId80') +
        `<w:p><w:hyperlink r:id="rId81">${run('밖의 주소')}</w:hyperlink></w:p>`,
    })
    // The picture of the text is told as missing; the page view drops the one of the header itself.
    expect(pdf.lost).toBe(1)
    expect(pdf.texts[0]).toContain('밖의 주소')
    expect(requests).toEqual(['http://word.test/'])
  })
})
