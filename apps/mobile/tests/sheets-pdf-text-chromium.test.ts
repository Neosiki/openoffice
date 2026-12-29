// @vitest-environment node
// The text of a sheet's PDF: the desktop's own print markup, drawn into a PDF by the phone's code in
// a real Chromium and read back with PDFium. What matters most: what the page does not show (white
// letters, the end of a cut text, hidden rows and columns) is not in the PDF. Then that characters
// the bundled fonts lack are drawn and can be read. Skipped without Playwright's Chromium.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  resolveEffectivePageSetup,
  type EffectivePageSetup,
} from '../../sheets/src/renderer/print-settings'
import type {
  PcPrintHtml,
  PrintVisual,
  PrintWorksheet,
} from '../src/renderer/editors/sheets/pdf/pcPrintModules'
import { BASE64, pageScript, pdfReader } from './helpers/pdfInChromium'

// The desktop's print markup alone: pcPrintModules.ts would bring the whole grid along.
const pcPrintHtml = Object.values(
  import.meta.glob<PcPrintHtml>('../../sheets/src/renderer/print-html.ts', { eager: true }),
)[0] as PcPrintHtml

const KEEP = process.env.SHEET_PDF_TEXT_OUT

const ENTRY = `
import { PdfFileWriter } from './src/renderer/editors/shared/pdfFile'
import { drawPrintPage, PrintFrame } from './src/renderer/editors/sheets/pdf/domToPdf'
import { defaultFaceSpecs, loadFace, pdfLibFontkit } from './src/renderer/editors/sheets/pdf/fonts'
import { createSink } from './src/renderer/editors/sheets/pdf/pdfSink'
import { TextLayerWriter } from './src/renderer/editors/shared/textLayerPdf'
${BASE64}
let faces
window.sheetPdf = async (html, paper) => {
  faces ??= await Promise.all((await defaultFaceSpecs()).map(async (spec) =>
    loadFace(spec, new Uint8Array(await (await fetch(spec.url)).arrayBuffer()))))
  const pieces = []
  const file = await PdfFileWriter.create(async (bytes) => { pieces.push(bytes.slice()) })
  const { pdf } = file
  pdf.registerFontkit(pdfLibFontkit)
  const unseen = new TextLayerWriter(pdf)
  const sink = createSink(pdf, faces, unseen, { written: () => file.writeStreams() })
  const frame = new PrintFrame(faces)
  try {
    for (const page of await frame.load(html)) {
      await drawPrintPage(frame, page, paper, sink)
      await file.writeStreams()
    }
  } finally { frame.dispose() }
  unseen.finish()
  await file.finish()
  return { pdf: base64(new Uint8Array(await new Blob(pieces).arrayBuffer())), stats: sink.stats }
}
`

interface Stats {
  readonly missingGlyphs: number
  readonly pictures: number
  readonly skippedVisuals: number
}

declare global {
  interface Window {
    sheetPdf(
      html: string,
      paper: { widthIn: number; heightIn: number },
    ): Promise<{ pdf: string; stats: Stats }>
  }
}

interface Cell {
  readonly v: string | number
  readonly s?: unknown
}

/** A sheet of the given rows; the last arguments hide rows and columns. */
function sheetOf(
  rows: readonly (readonly (Cell | string | number | null)[])[],
  options: { hiddenRows?: number[]; hiddenColumns?: number[]; widths?: number[] } = {},
): PrintWorksheet {
  const columns = Math.max(...rows.map((row) => row.length))
  const at = (row: number, column: number): Cell | null => {
    const cell = rows[row]?.[column] ?? null
    return cell === null || typeof cell === 'object' ? cell : { v: cell }
  }
  const sheet = {
    getLastRow: () => rows.length - 1,
    getLastColumn: () => columns - 1,
    getRowHeight: () => 24,
    getColumnWidth: (column: number) => options.widths?.[column] ?? 90,
    getSheet: () => ({
      getRowVisible: (row: number) => !options.hiddenRows?.includes(row),
      getColVisible: (column: number) => !options.hiddenColumns?.includes(column),
    }),
    getMergedRanges: () => [],
    getRange(row: number, column: number, height?: number, width?: number) {
      if (height === undefined || width === undefined) {
        return { getCellStyleData: () => at(row, column)?.s ?? null }
      }
      const grid = <T>(read: (cell: Cell | null) => T) =>
        Array.from({ length: height }, (_, r) =>
          Array.from({ length: width }, (_, c) => read(at(row + r, column + c))),
        )
      return {
        getDisplayValues: () => grid((cell) => String(cell?.v ?? '')),
        getValues: () => grid((cell) => cell?.v ?? ''),
      }
    },
  }
  return sheet as unknown as PrintWorksheet
}

/** The desktop's rules for a picture (apps/sheets/src/renderer/styles.css), as its snapshot has them. */
const PICTURE_CSS = `
.xlsx-print-visual { display: contents; }
.xlsx-image { display: block; width: 100%; height: 100%; margin: 0; object-fit: contain; }
.xlsx-image-crop { position: relative; display: block; width: 100%; height: 100%; overflow: hidden; }
.xlsx-image-crop img { position: absolute; display: block; max-width: none; }
.xlsx-image-rotated { position: absolute; inset: 0; container-type: size; }
.xlsx-image-rotated-inner { position: absolute; top: 50%; left: 50%; }
`

/** A picture over the cells at `left`, `top` px of the sheet, with the desktop's markup inside. */
const picture = (
  box: { left: number; top: number; width: number; height: number },
  markup: string,
): PrintVisual => ({
  id: `p${box.left}-${box.top}`,
  fromRow: 0,
  fromColumn: 0,
  // Grows the printed area the way the desktop does for a picture past the data.
  toRow: Math.floor((box.top + box.height) / 24),
  toColumn: 3,
  offsetXPx: box.left,
  offsetYPx: box.top,
  widthPx: box.width,
  heightPx: box.height,
  html: `<div class="xlsx-print-visual" style="position:relative">${markup}</div>`,
})
const plain = (src: string, style = '') => `<img class="xlsx-image" style="${style}" src="${src}">`

const squeeze = (text: string) => text.replace(/\s+/gu, '')
const fill = (rgb: string) => ({ bg: { rgb } })
const ink = (rgb: string) => ({ cl: { rgb } })

describe.skipIf(!existsSync(chromium.executablePath()))(
  'the text of a sheet PDF',
  { timeout: 120_000 },
  () => {
    let browser: Browser
    let page: Page
    let read: Awaited<ReturnType<typeof pdfReader>>

    beforeAll(async () => {
      read = await pdfReader()
      const script = await pageScript(ENTRY)
      browser = await chromium.launch()
      page = await browser.newPage()
      await page.addScriptTag({ content: script })
    }, 120_000)

    afterAll(async () => {
      await browser?.close()
    })

    async function exported(
      name: string,
      sheet: PrintWorksheet,
      setup: Partial<EffectivePageSetup> = {},
      visuals: readonly PrintVisual[] = [],
    ) {
      const document = pcPrintHtml.layoutSheetPrint(
        sheet,
        { ...resolveEffectivePageSetup({}, null, null), ...setup },
        'Book',
        'Sheet1',
        new Map(),
        { visuals, css: PICTURE_CSS },
      )
      const { html } = pcPrintHtml.assemblePrintHtml([document])
      const { pdf, stats } = await page.evaluate(
        ([markup, paper]) => window.sheetPdf(markup, paper),
        [html, { widthIn: document.paper.widthIn, heightIn: document.paper.heightIn }] as const,
      )
      const bytes = new Uint8Array(Buffer.from(pdf, 'base64'))
      if (KEEP) {
        mkdirSync(KEEP, { recursive: true })
        writeFileSync(join(KEEP, `${name}.pdf`), bytes)
      }
      const result = read(bytes, 2)
      return { ...result, stats, html, all: result.texts.join('\n') }
    }

    it('leaves out letters in the color of their cell', async () => {
      const { all, html } = await exported(
        'same-color',
        sheetOf([
          [{ v: '흰글비밀', s: ink('#ffffff') }, '보이는 글'],
          [{ v: '노란글비밀', s: { ...fill('#ffff00'), ...ink('#ffff00') } }, '다음 줄'],
          [
            { v: '거의비밀', s: ink('#fdfdfd') },
            { v: '회색 글', s: ink('#999999') },
          ],
          [{ v: '흰 제목', s: { ...fill('#1f3864'), ...ink('#ffffff') } }, 12345],
        ]),
      )
      expect(html).toContain('흰글비밀')
      expect(all).not.toMatch(/비밀/)
      for (const text of ['보이는 글', '다음 줄', '회색 글', '흰 제목', '12345'])
        expect(all).toContain(text)
    })

    it('leaves out the part of a text that the next cell cuts off', async () => {
      const { all, html } = await exported(
        'cut',
        sheetOf(
          [
            ['가나다라마바사 뒤는비밀', '옆 칸'],
            [{ v: '아자차카타파하 끝은비밀', s: { ht: 3 } }, '끝'],
            [null, null],
          ],
          { widths: [90, 90] },
        ),
      )
      expect(html).toContain('뒤는비밀')
      expect(all).not.toContain('비밀')
      expect(all).toContain('가나다라')
      // The desktop's print markup cuts right-aligned text at its end too.
      expect(all).toContain('아자차카')
      expect(all).toContain('옆 칸')
    })

    it('leaves out hidden rows and columns', async () => {
      const { all } = await exported(
        'hidden',
        sheetOf(
          [
            ['이름', '주민비밀', '부서'],
            ['숨은행비밀', '비밀', '비밀'],
            ['김하나', '비밀번호', '총무'],
          ],
          { hiddenRows: [1], hiddenColumns: [1] },
        ),
      )
      expect(all).not.toContain('비밀')
      for (const text of ['이름', '부서', '김하나', '총무']) expect(all).toContain(text)
    })

    it('shows a text that runs over the filled empty cells beside it', async () => {
      const { all, pages } = await exported(
        'overflow',
        sheetOf([
          [
            '칸 밖으로 넘치는 긴 제목입니다',
            { v: '', s: fill('#ffe699') },
            { v: '', s: fill('#ffe699') },
          ],
        ]),
      )
      expect(squeeze(all)).toContain('칸밖으로넘치는긴제목입니다')
      // Dark ink on the filled cells: the fill is under the text, not over it.
      const { width, height, pixels } = pages[0]!
      let inkOnFill = 0
      for (let y = 0; y < height; y += 1) {
        for (let x = 1; x < width; x += 1) {
          const pixel = (y * width + x) * 4
          const isFill = (at: number) =>
            Math.abs(pixels[at]! - 0x99) < 6 && Math.abs(pixels[at + 2]! - 0xff) < 6
          if (isFill(pixel - 4) && Math.max(pixels[pixel]!, pixels[pixel + 2]!) < 140)
            inkOnFill += 1
        }
      }
      expect(inkOnFill).toBeGreaterThan(20)
    })

    it('draws rare syllables, Hanja, kana and emoji, and gives them back as text', async () => {
      const { all, stats, painted } = await exported(
        'rare',
        sheetOf(
          [
            ['뷁 쀍 똠방각하 펲시'],
            ['大韓民國 만세'],
            [{ v: '굵은 漢字', s: { bl: 1 } }],
            ['ひらがな カタカナ'],
            ['좋아요 👍 끝'],
            [{ v: '漢字비밀', s: ink('#ffffff') }],
          ],
          { widths: [300] },
        ),
      )
      expect(stats.missingGlyphs).toBe(0)
      for (const text of [
        '뷁 쀍 똠방각하 펲시',
        '大韓民國 만세',
        '굵은 漢字',
        'ひらがな カタカナ',
        '좋아요 👍 끝',
      ])
        expect(all).toContain(text)
      expect(all).not.toContain('비밀')
      expect(all.match(/漢字/g)).toHaveLength(1)
      expect(painted).toBeGreaterThan(2000)
    })

    describe('with pictures over the cells', () => {
      /** Pictures made in the page: one color, one with its right half see-through, four corners. */
      const made = () =>
        page.evaluate(() => {
          const draw = (
            type: string,
            paint: (ctx: CanvasRenderingContext2D) => void,
            [width, height] = [80, 80],
          ) => {
            const canvas = document.createElement('canvas')
            canvas.width = width as number
            canvas.height = height as number
            paint(canvas.getContext('2d') as CanvasRenderingContext2D)
            return canvas.toDataURL(type)
          }
          const fillAll = (color: string) => (ctx: CanvasRenderingContext2D) => {
            ctx.fillStyle = color
            ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
          }
          return {
            red: draw('image/png', fillAll('#ff0000')),
            photo: draw('image/jpeg', fillAll('#0000ff')),
            half: draw('image/png', (ctx) => {
              ctx.fillStyle = '#ff0000'
              ctx.fillRect(0, 0, 40, 80)
            }),
            ring: draw('image/png', (ctx) => {
              ctx.strokeStyle = '#ff0000'
              ctx.lineWidth = 6
              ctx.strokeRect(5, 5, 70, 70)
            }),
            corners: draw('image/png', (ctx) => {
              const colors = ['#ff0000', '#00ff00', '#0000ff', '#000000']
              colors.forEach((color, at) => {
                ctx.fillStyle = color
                ctx.fillRect((at % 2) * 40, Math.floor(at / 2) * 40, 40, 40)
              })
            }),
            webp: draw('image/webp', fillAll('#ff00ff')),
          }
        })

      const setup = {
        margins: { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
      }
      /** RGB of the PDF at sheet px (margins half an inch, PDF pixels two to a point). */
      const colorAt = (
        { pages }: { pages: { width: number; pixels: Uint8Array }[] },
        left: number,
        top: number,
      ) => {
        const sheet = pages[0]!
        const at = (Math.round(72 + top * 1.5) * sheet.width + Math.round(72 + left * 1.5)) * 4
        return [sheet.pixels[at + 2], sheet.pixels[at + 1], sheet.pixels[at]].map((channel) =>
          Math.round((channel as number) / 51),
        )
      }
      const RED = [5, 0, 0]
      const GREEN = [0, 5, 0]
      const BLUE = [0, 0, 5]
      const WHITE = [5, 5, 5]

      const rows = sheetOf(
        [
          ['첫줄덮인글', '둘째칸글'],
          ['아랫줄글', '끝글'],
        ],
        { widths: [90, 90] },
      )

      it('leaves out text an opaque picture hides', async () => {
        const { red, photo } = await made()
        for (const src of [red, photo]) {
          const result = await exported('hidden-by-picture', rows, setup, [
            picture({ left: 0, top: 0, width: 88, height: 24 }, plain(src, 'object-fit:fill')),
          ])
          expect(result.html).toContain('첫줄덮인글')
          expect(result.all).not.toMatch(/첫줄|덮인/)
          for (const text of ['둘째칸글', '아랫줄글', '끝글']) expect(result.all).toContain(text)
          expect(result.stats).toMatchObject({ pictures: 1, skippedVisuals: 0 })
          expect(colorAt(result, 44, 12)).toEqual(src === red ? RED : BLUE)
          expect(colorAt(result, 44, 40)).not.toEqual(RED)
        }
      })

      it('keeps text that shows through a picture or beside its paint', async () => {
        const { half, ring, red } = await made()
        // A seal over a name: the name is seen inside the ring.
        const seal = await exported('seal', rows, setup, [
          picture({ left: 0, top: -30, width: 88, height: 88 }, plain(ring)),
        ])
        expect(seal.all).toContain('첫줄덮인글')
        // Its left half is paint, its right half nothing.
        const cut = await exported('half', rows, setup, [
          picture({ left: 0, top: 0, width: 88, height: 24 }, plain(half, 'object-fit:fill')),
        ])
        expect(cut.all).not.toContain('첫줄')
        expect(cut.all).toContain('인글')
        const faint = await exported('faint', rows, setup, [
          picture(
            { left: 0, top: 0, width: 88, height: 24 },
            plain(red, 'object-fit:fill;opacity:0.5'),
          ),
        ])
        expect(faint.all).toContain('첫줄덮인글')
        const [red5, green5, blue5] = colorAt(faint, 86, 3) as number[]
        expect(red5).toBe(5)
        expect([2, 3]).toContain(green5)
        expect([2, 3]).toContain(blue5)
      })

      it('hides text that two pictures cover together', async () => {
        const { red, photo } = await made()
        const { all } = await exported('two', rows, setup, [
          picture({ left: 0, top: 0, width: 37, height: 24 }, plain(red, 'object-fit:fill')),
          picture({ left: 37, top: 0, width: 51, height: 24 }, plain(photo, 'object-fit:fill')),
        ])
        expect(all).not.toMatch(/[첫덮인]/)
        expect(all).toContain('둘째칸글')
      })

      it('fits, crops and turns a picture as the desktop does', async () => {
        const { red, corners, webp } = await made()
        // Square picture in a wide box: white on both sides, and nothing hidden there.
        const wide = await exported('contain', rows, setup, [
          picture({ left: 0, top: 60, width: 200, height: 40 }, plain(red)),
        ])
        expect(colorAt(wide, 100, 80)).toEqual(RED)
        expect(colorAt(wide, 60, 80)).toEqual(WHITE)
        expect(colorAt(wide, 140, 80)).toEqual(WHITE)
        // Only the right half of the picture, filling the box.
        const cropped = await exported('crop', rows, setup, [
          picture(
            { left: 0, top: 60, width: 80, height: 80 },
            `<span class="xlsx-image-crop"><img src="${corners}" style="width:200%;height:100%;left:-100%;top:0%"></span>`,
          ),
        ])
        expect(colorAt(cropped, 10, 70)).toEqual(GREEN)
        expect(colorAt(cropped, 70, 70)).toEqual(GREEN)
        expect(colorAt(cropped, 10, 130)).toEqual([0, 0, 0])
        expect(colorAt(cropped, 90, 70)).toEqual(WHITE)
        // A quarter turn clockwise: top left goes to top right.
        const turned = await exported('turned', rows, setup, [
          picture(
            { left: 0, top: 60, width: 80, height: 80 },
            `<div class="xlsx-image-rotated"><div class="xlsx-image-rotated-inner" style="width:100cqw;height:100cqh;transform:translate(-50%, -50%) rotate(90deg)">${plain(corners)}</div></div>`,
          ),
        ])
        expect(colorAt(turned, 60, 80)).toEqual(RED)
        expect(colorAt(turned, 60, 120)).toEqual(GREEN)
        expect(colorAt(turned, 20, 80)).toEqual(BLUE)
        // A kind of file a PDF does not know.
        const other = await exported('webp', rows, setup, [
          picture({ left: 0, top: 60, width: 40, height: 40 }, plain(webp)),
        ])
        expect(colorAt(other, 20, 80)).toEqual([5, 0, 5])
        expect(other.stats.pictures).toBe(1)
      })

      it('shows a photo upright whichever way the camera was held', async () => {
        // Four corners, stored for each EXIF orientation so that a browser shows them the same.
        const photos = await page.evaluate(() => {
          const stored = ['RGBK', 'GRKB', 'KBGR', 'BKRG', 'RBGK', 'GKRB', 'KGBR', 'BRKG']
          const colors: Record<string, string> = {
            R: '#ff0000',
            G: '#00ff00',
            B: '#0000ff',
            K: '#000000',
          }
          return stored.map((corners, index) => {
            const canvas = document.createElement('canvas')
            canvas.width = canvas.height = 80
            const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
            for (const [at, corner] of [...corners].entries()) {
              ctx.fillStyle = colors[corner] as string
              ctx.fillRect((at % 2) * 40, Math.floor(at / 2) * 40, 40, 40)
            }
            const jpeg = atob(canvas.toDataURL('image/jpeg', 1).split(',')[1] as string)
            const note = [
              ...[0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8],
              ...[0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, index + 1, 0, 0, 0, 0, 0, 0],
            ]
            const noted = jpeg.slice(0, 2) + String.fromCharCode(...note) + jpeg.slice(2)
            return `data:image/jpeg;base64,${btoa(noted)}`
          })
        })
        for (const [index, photo] of photos.entries()) {
          const shown = await exported(`photo-${index + 1}`, rows, setup, [
            picture({ left: 0, top: 60, width: 80, height: 80 }, plain(photo)),
          ])
          const corners = [
            [20, 80],
            [60, 80],
            [20, 120],
            [60, 120],
          ].map(([left, top]) => colorAt(shown, left as number, top as number))
          expect(corners, `orientation ${index + 1}`).toEqual([RED, GREEN, BLUE, [0, 0, 0]])
        }
      })

      it('counts a picture it cannot read and goes on', async () => {
        const { all, stats } = await exported('broken', rows, setup, [
          picture(
            { left: 0, top: 0, width: 88, height: 24 },
            plain('data:image/png;base64,AAAA', 'object-fit:fill'),
          ),
        ])
        expect(stats).toMatchObject({ pictures: 0, skippedVisuals: 1 })
        expect(all).toContain('첫줄덮인글')
      })
    })

    it('counts what the device cannot draw either, and still draws the rest', async () => {
      const { stats, all } = await exported('missing', sheetOf([['漢\u{0378}字']]))
      expect(stats.missingGlyphs).toBe(1)
      expect(all).toContain('漢')
      expect(all).toContain('字')
    })
  },
)
