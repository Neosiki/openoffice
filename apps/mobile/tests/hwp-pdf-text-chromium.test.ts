// @vitest-environment node
// The text of a Hangul PDF (textLayer.ts): the real page pictures in a real Chromium, the PDF read
// back with PDFium. What matters most: text a page does not show is not in the PDF. A document
// holds plenty of it (white letters, covered text, memos, prompts), and a person who sends the PDF
// cannot see that it went along. Skipped when Playwright's Chromium is not installed.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  columnsDocument,
  coveredTextDocument,
  hiddenCommentDocument,
  nestedTableDocument,
  openFixture,
  pagesOf,
  scriptsDocument,
  startEngine,
  turnedBoxDocument,
  unseenTextDocument,
  verticalCellsDocument,
  type TextPage,
} from './helpers/hwpTextPages'
import { BASE64, pageScript, pdfReader } from './helpers/pdfInChromium'

/** Set to keep the PDFs for a look by eye. */
const KEEP = process.env.HWP_PDF_TEXT_OUT

const ENTRY = `
import { openRasterPdfFile, renderSvgPageToJpeg } from './src/renderer/editors/shared/pdfExport'
${BASE64}
window.makePdf = async (pages, picture) => {
  const cache = new Map()
  const pieces = []
  const file = await openRasterPdfFile(async (bytes) => void pieces.push(bytes.slice()))
  const started = performance.now()
  for (const page of pages) {
    const one = await renderSvgPageToJpeg(page.svg, page.width, page.height, [], { fontCssCache: cache, textLayout: page.textLayout })
    if (picture) await file.addPage(one)
    else {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1, 1)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      await file.addPage({ ...one, bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' })
    }
  }
  const ms = performance.now() - started
  await file.finish()
  return { pdf: base64(new Uint8Array(await new Blob(pieces).arrayBuffer())), ms }
}
window.plainPicture = async (page) => base64((await renderSvgPageToJpeg(page.svg, page.width, page.height)).bytes)
window.textPicture = async (page) => base64((await renderSvgPageToJpeg(page.svg, page.width, page.height, [], { textLayout: page.textLayout })).bytes)
`

declare global {
  interface Window {
    makePdf(pages: TextPage[], picture: boolean): Promise<{ pdf: string; ms: number }>
    plainPicture(page: TextPage): Promise<string>
    textPicture(page: TextPage): Promise<string>
  }
}

const squeeze = (text: string) => text.replace(/\s+/gu, '')

// Every page is drawn several times with megabytes of fonts: the default five seconds are too few.
const SLOW = { timeout: 120_000 }

describe.skipIf(!existsSync(chromium.executablePath()))('the text of a Hangul PDF', SLOW, () => {
  let browser: Browser
  let page: Page
  let read: Awaited<ReturnType<typeof pdfReader>>

  beforeAll(async () => {
    read = await pdfReader()
    await startEngine()
    const script = await pageScript(ENTRY)
    browser = await chromium.launch()
    page = await browser.newPage()
    await page.addScriptTag({ content: script })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
  })

  async function exported(name: string, pages: TextPage[], picture = false) {
    const { pdf, ms } = await page.evaluate(([list, own]) => window.makePdf(list, own), [
      pages,
      picture,
    ] as const)
    const bytes = new Uint8Array(Buffer.from(pdf, 'base64'))
    const result = read(bytes)
    if (KEEP) {
      mkdirSync(KEEP, { recursive: true })
      writeFileSync(join(KEEP, `${name}.pdf`), bytes)
      writeFileSync(join(KEEP, `${name}.txt`), result.texts.join('\n=====\n'))
      const plain = await page.evaluate(async (list) => {
        const started = performance.now()
        for (const one of list) await window.plainPicture(one)
        return performance.now() - started
      }, pages)
      writeFileSync(join(KEEP, `${name}.ms`), `${ms / pages.length} ${plain / pages.length}`)
    }
    return { ...result, all: result.texts.join('\n') }
  }

  it('leaves out white letters, memos and field prompts', async () => {
    const pages = pagesOf(unseenTextDocument())
    // The document does hold them, where the text comes from.
    expect(squeeze(pages[0]!.svg.replace(/<[^>]*>/g, ''))).toContain('흰글자비밀')
    expect(pages[0]!.textLayout).toContain('안내문비밀')
    const { all, painted } = await exported('unseen', pages)
    expect(all).not.toMatch(/비|밀/)
    expect(all).toContain('보이는 첫 문장입니다.')
    expect(all).toContain('뒤의 보이는 말')
    expect(all).toContain('그리고 회색글')
    expect(all).toContain('누름틀 자리:')
    expect(painted).toBe(0)
  })

  it('leaves out text under a filled box and keeps light letters on a dark one', async () => {
    const pages = pagesOf(coveredTextDocument())
    expect(squeeze(pages[0]!.svg.replace(/<[^>]*>/g, ''))).toContain('덮인글비밀')
    const { all } = await exported('covered', pages)
    expect(all).not.toMatch(/[인비밀]/)
    expect(all).toContain('덮개 위의 줄')
    expect(all).toContain('덮개 아래의 줄')
    expect(all).toContain('어두운 상자의 흰 글자')
  })

  it('leaves out a hidden comment', async () => {
    const { all } = await exported('comment', pagesOf(await hiddenCommentDocument()))
    expect(all).not.toContain('비밀')
    expect(all).toContain('숨은 설명이 달린 문단')
  })

  it('leaves out what a clip cuts away, one letter at a time', async () => {
    const letters = [...'보이는글잘린비밀']
      .map(
        (char, at) => `<text x="${20 + at * 20}" y="40" font-size="20" fill="#000">${char}</text>`,
      )
      .join('')
    const svg = (inner: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><defs><clipPath id="c"><rect x="0" y="0" width="100" height="100"/></clipPath></defs><rect width="400" height="200" fill="#fff"/>${inner}</svg>`
    const cut = {
      svg: svg(`<g clip-path="url(#c)">${letters}</g>`),
      width: 400,
      height: 200,
      textLayout: '',
    }
    const faint = {
      ...cut,
      svg: svg(
        letters.replaceAll('fill="#000"', 'fill="#000" fill-opacity="0"') +
          '<text x="20" y="120" font-size="20">남는 글</text>',
      ),
    }
    // Hidden letters right under ones that are seen.
    const stacked = {
      ...cut,
      svg: svg(
        letters.replaceAll('fill="#000"', 'fill="#fff"') +
          [...'위에놓인글자여섯']
            .map((char, at) => `<text x="${20 + at * 20}" y="40" font-size="20">${char}</text>`)
            .join(''),
      ),
    }
    // A letter drawn wider than its slot lies over the box of the white one next to it.
    const beside = {
      ...cut,
      svg: svg(
        '<text x="20" y="60" font-size="40" fill="#000000">넓</text>' +
          '<text x="50" y="60" font-size="40" fill="#ffffff">비</text>' +
          '<text x="80" y="60" font-size="40" fill="#000000">글</text>',
      ),
    }
    // A cover that ends between two letters.
    const half = {
      ...cut,
      svg: svg(letters + '<rect x="100" y="0" width="300" height="100" fill="#ddeeff"/>'),
    }
    const { texts } = await exported('cut', [cut, faint, stacked, beside, half])
    expect(squeeze(texts[0]!)).toBe('보이는글')
    expect(squeeze(texts[1]!)).toBe('남는글')
    expect(squeeze(texts[2]!)).toBe('위에놓인글자여섯')
    expect(squeeze(texts[3]!)).toBe('넓글')
    expect(squeeze(texts[4]!)).toBe('보이는글')
  })

  it('does not take the ink of a close line for that of a hidden one', async () => {
    // Black on black: only where the ink is tells them apart.
    const line = (text: string, y: number) =>
      [...text]
        .map((char, at) => `<text x="${20 + at * 20}" y="${y}" font-size="20">${char}</text>`)
        .join('')
    const hidden = (gap: number) =>
      gap === 0.6 ? ['숨은줄비밀이야', '아래에도감춤'] : ['숨은', '감춤']
    const pages = [0.6, 0.8, 1, 1.1, 1.2].map((gap) => ({
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200">' +
        '<defs><clipPath id="c"><rect width="400" height="20"/></clipPath></defs>' +
        '<rect width="400" height="200" fill="#fff"/>' +
        `<g clip-path="url(#c)">${line(hidden(gap)[0]!, 100 - gap * 20)}</g>` +
        `${line('ㅎ보이는글자들은남는다', 100)}` +
        `<g clip-path="url(#c)">${line(hidden(gap)[1]!, 100 + gap * 20)}</g></svg>`,
      width: 400,
      height: 200,
      textLayout: '',
    }))
    const { texts } = await exported('close', pages)
    expect(texts.map(squeeze)).toEqual(pages.map(() => 'ㅎ보이는글자들은남는다'))
  })

  it('reads old Hangul, Hanja, kana and emoji back', async () => {
    const { all, painted } = await exported('scripts', pagesOf(scriptsDocument()))
    for (const text of [
      '漢字와 한글 大韓民國',
      '옛한글 ᄒᆞᆫ글 나랏말ᄊᆞ미',
      // the engine draws a skin tone as a character of its own
      '이모지 😀 👍',
      'カタカナ ひらがな',
      '뷁 쀍 똠방각하',
      'English words, 123.45 (test)',
    ])
      expect(all).toContain(text)
    expect(painted).toBe(0)
  })

  it('reads headers, footers, notes and columns in order', async () => {
    const { texts } = await exported('columns', pagesOf(columnsDocument()))
    const first = texts[0]!
    for (const text of ['머리말 글자', '꼬리말 글자', '각주에 적은 글'])
      expect(first).toContain(text)
    const numbers = [...squeeze(texts.join('')).matchAll(/문장(\d+)번/g)].map((match) => +match[1]!)
    expect(numbers).toEqual(Array.from({ length: 70 }, (_, at) => at + 1))
  })

  it('reads cells, a table in a cell and vertical cells as words', async () => {
    const { all } = await exported('nested', pagesOf(nestedTableDocument()))
    for (const text of [
      '표 앞의 글',
      '왼쪽 칸',
      '오른쪽 칸',
      '아래 칸',
      '안쪽 표 글',
      '표 뒤의 글',
    ])
      expect(all).toContain(text)
    expect(all.indexOf('왼쪽 칸')).toBeLessThan(all.indexOf('표 뒤의 글'))
    const vertical = await exported('vertical', pagesOf(await verticalCellsDocument()))
    for (const text of ['왼쪽 칸', '오른쪽 칸', '아래 칸']) expect(vertical.all).toContain(text)
  })

  it('reads a turned text box', async () => {
    const { all } = await exported('turned', pagesOf(turnedBoxDocument()))
    expect(all).toContain('돌린 글상자 안의 글')
    expect(all).toContain('돌린 상자가 있는 문서')
  })

  it('reads every letter a real document draws, and nothing else', async () => {
    const pages = pagesOf(openFixture('memo-source.hwp')).slice(0, 14)
    const { texts, painted } = await exported('real', pages)
    const count = (text: string) => {
      const letters = new Map<string, number>()
      for (const char of squeeze(text)) letters.set(char, (letters.get(char) ?? 0) + 1)
      return letters
    }
    pages.forEach((sheet, index) => {
      const drawn = [...sheet.svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)]
        .map((match) =>
          match[1]!.replace(
            /&(amp|lt|gt|quot|apos);/g,
            (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name] ?? '',
          ),
        )
        .join('')
      expect(count(texts[index]!), `page ${index + 1}`).toEqual(count(drawn))
    })
    expect(painted).toBe(0)
    // Words keep their spaces, across letters of any width.
    expect(texts[5]).toContain(
      '정부는 지난해부터 코로나19 백신의 충분한 확보를 통해 국내 예방접종을',
    )
    expect(texts[5]).toContain('현재까지 올해 확보한 백신 1억 6천만회분 중 약 2천7백만회분이')
  })

  it('draws Batang with serif letters, not the gothic ones', async () => {
    const picture = (families: string) =>
      page.evaluate((one) => window.plainPicture(one), {
        svg: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><text x="20" y="60" font-size="40" font-family="${families}">바탕체</text></svg>`,
        width: 200,
        height: 100,
        textLayout: '',
      })
    // The first name is on no device, as most fonts of a Hangul document are not on a phone. Names
    // this computer may have a font of come after the ones the app answers for.
    const batang = await picture("'No Such Myeongjo','Batang','바탕',serif")
    expect(batang).toBe(await picture("'GenOffice Serif KR',serif"))
    expect(batang).not.toBe(await picture("'Malgun Gothic','맑은 고딕',sans-serif"))
  })

  it('does not change the page picture', async () => {
    const sheet = pagesOf(coveredTextDocument())[0]!
    const plain = await page.evaluate((one) => window.plainPicture(one), sheet)
    const withText = await page.evaluate((one) => window.textPicture(one), sheet)
    expect(withText).toBe(plain)
  })
})
