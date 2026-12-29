// @vitest-environment node
// Charts in a sheet PDF, in a real Chromium: the desktop's chart component is laid out in the hidden
// page, goes into the PDF as a picture, and PDFium reads the text over it. A label nobody can see on
// the page (in the color of its paper, cut off, under a picture, on another page) must not be there.
// Skipped without Playwright's Chromium.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BASE64, pageScript, pdfReader } from './helpers/pdfInChromium'

const KEEP = process.env.SHEET_PDF_TEXT_OUT
const SHEETS = '../sheets/src/renderer'

/** Vite's `import.meta.glob` modules, for a bundle made without Vite. */
const MODULES = {
  pcGridModules: `export * as pcWorkbookVisuals from '${SHEETS}/WorkbookVisuals'`,
  pcPrintModules: `
    export * as pcPrintHtml from '${SHEETS}/print-html'
    export * as pcPrintVisuals from '${SHEETS}/print-visuals'`,
}

const ENTRY = `
import { PdfFileWriter } from './src/renderer/editors/shared/pdfFile'
import { drawPrintPage, PrintFrame } from './src/renderer/editors/sheets/pdf/domToPdf'
import { defaultFaceSpecs, loadFace, pdfLibFontkit } from './src/renderer/editors/sheets/pdf/fonts'
import { planPageJob } from './src/renderer/editors/sheets/pdf/pageJob'
import { createSink } from './src/renderer/editors/sheets/pdf/pdfSink'
import { snapshotVisuals } from './src/renderer/editors/sheets/pdf/visualStage'
import { TextLayerWriter } from './src/renderer/editors/shared/textLayerPdf'
import { resolveEffectivePageSetup } from '${SHEETS}/print-settings'
${BASE64}
let faces
window.chartPdf = async (cells, visuals, setup) => {
  faces ??= await Promise.all((await defaultFaceSpecs()).map(async (spec) =>
    loadFace(spec, new Uint8Array(await (await fetch(spec.url)).arrayBuffer()))))
  const at = (row, column) => cells[row]?.[column] ?? ''
  const grid = (row, column, height, width) =>
    Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => at(row + r, column + c)))
  const asked = []
  const sheet = {
    getMaxRows: () => 200, getMaxColumns: () => 30,
    getLastRow: () => cells.length - 1, getLastColumn: () => 3,
    getRowHeight: () => 20, getColumnWidth: () => 80,
    getMergedRanges: () => [],
    getSheet: () => ({ getRowVisible: () => true, getColVisible: () => true, getConfig: () => ({ rightToLeft: 0 }) }),
    getRange: (row, column, height, width) => height === undefined
      ? { getCellStyleData: () => null }
      : { getDisplayValues: () => grid(row, column, height, width).map((line) => line.map(String)), getValues: () => grid(row, column, height, width) },
  }
  for (const name of ['setRowCount', 'setColumnCount', 'addFloatDomToRange']) sheet[name] = () => { asked.push(name) }
  const runtime = { univerAPI: { getActiveWorkbook: () => ({ getSheetBySheetId: () => sheet }), registerComponent: () => { asked.push('registerComponent') } } }
  const reads = []
  window.desktopApi = { readWorkbookMedia: async ({ visualId }) => {
    reads.push(visualId)
    if (visualId.startsWith('lost')) throw new Error('gone')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 20
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffff00'
    ctx.fillRect(0, 0, 20, 20)
    return { mediaType: 'image/png', base64: canvas.toDataURL('image/png').split(',')[1] }
  } }
  const objects = await snapshotVisuals(runtime, { sessionId: 's' }, visuals, 'sheet-1')
  const early = reads.length
  const plan = planPageJob({
    worksheet: sheet, setup: { ...resolveEffectivePageSetup({}, null, null), ...setup }, breaks: null,
    fileName: 'Book', sheetName: 'Sheet1', pictures: new Map(), visuals: objects.snapshot, now: new Date(),
  })
  const pieces = []
  const file = await PdfFileWriter.create(async (bytes) => { pieces.push(bytes.slice()) })
  const { pdf } = file
  pdf.registerFontkit(pdfLibFontkit)
  const unseen = new TextLayerWriter(pdf)
  const sink = createSink(pdf, faces, unseen, { written: () => file.writeStreams(), pictures: objects.pictures })
  const frame = new PrintFrame(faces)
  try {
    for (const { html } of plan.batches(4))
      for (const page of await frame.load(html)) {
        await drawPrintPage(frame, page, plan.paper, sink, objects.texts)
        await file.writeStreams()
      }
  } finally { frame.dispose() }
  unseen.finish()
  await file.finish()
  const bytes = new Uint8Array(await new Blob(pieces).arrayBuffer())
  return { pdf: base64(bytes), stats: sink.stats, failed: objects.failed, asked, reads, early, left: document.querySelectorAll('iframe').length }
}
`

type Chart = Record<string, unknown>
interface Visual {
  readonly id: string
  readonly sheetId: string
  readonly kind: string
  readonly anchor: unknown
  readonly chart?: Chart
  readonly mediaPath?: string
}

declare global {
  interface Window {
    chartPdf(
      cells: (string | number)[][],
      visuals: Visual[],
      setup: Record<string, unknown>,
    ): Promise<{
      pdf: string
      stats: { pictures: number; skippedVisuals: number }
      failed: number
      asked: string[]
      /** Picture files read, and how many of them before the first page was drawn. */
      reads: string[]
      early: number
      left: number
    }>
  }
}

/** Rows are 20 px, columns 80 px. */
const over = (fromRow: number, fromColumn: number, toRow: number, toColumn: number) => ({
  fromRow,
  fromColumn,
  toRow,
  toColumn,
  fromRowOffset: 0,
  fromColumnOffset: 0,
  toRowOffset: 0,
  toColumnOffset: 0,
  explicitTo: true,
})

const SALES = {
  name: '매출액',
  categories: ['일월', '이월', '삼월', '사월'],
  values: [120, 340, 260, 410],
  color: '#c00000',
}
const COSTS = { ...SALES, name: '비용', values: [90, 200, 180, 220], color: '#00b050' }

const chart = (data: Chart, anchor: unknown = over(2, 0, 18, 6), id = 'chart-1'): Visual => ({
  id,
  sheetId: 'sheet-1',
  kind: 'chart',
  anchor,
  chart: { chartTypes: ['barChart'], title: '분기 실적', series: [SALES, COSTS], ...data },
})

const squeeze = (text: string) => text.replace(/\s+/gu, '')

describe.skipIf(!existsSync(chromium.executablePath()))(
  'charts in a sheet PDF',
  { timeout: 120_000 },
  () => {
    let browser: Browser
    let page: Page
    let read: Awaited<ReturnType<typeof pdfReader>>

    beforeAll(async () => {
      read = await pdfReader()
      const script = await pageScript(ENTRY, MODULES)
      browser = await chromium.launch()
      page = await browser.newPage()
      page.on('pageerror', (error) => console.error(error))
      page.on('console', (message) => {
        if (message.type() === 'warning') console.warn(message.text())
      })
      await page.addScriptTag({ content: script })
    }, 120_000)

    afterAll(async () => {
      await browser?.close()
    })

    async function exported(
      name: string,
      visuals: Visual[],
      cells: (string | number)[][] = [['표 제목', '값']],
      setup: Record<string, unknown> = {},
    ) {
      const { pdf, ...rest } = await page.evaluate((input) => window.chartPdf(...input), [
        cells,
        visuals,
        setup,
      ] as [(string | number)[][], Visual[], Record<string, unknown>])
      const bytes = new Uint8Array(Buffer.from(pdf, 'base64'))
      if (KEEP) {
        mkdirSync(KEEP, { recursive: true })
        writeFileSync(join(KEEP, `chart-${name}.pdf`), bytes)
      }
      const result = read(bytes, 2)
      return { ...result, ...rest, all: squeeze(result.texts.join('\n')) }
    }

    /** Pixels of about this color on a page. */
    const painted = (
      { pages }: Awaited<ReturnType<typeof exported>>,
      [red, green, blue]: [number, number, number],
      at = 0,
    ) => {
      const { pixels } = pages[at]!
      let count = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const near = (value: number | undefined, wanted: number) =>
          Math.abs((value ?? 0) - wanted) < 12
        if (near(pixels[i], blue) && near(pixels[i + 1], green) && near(pixels[i + 2], red))
          count += 1
      }
      return count
    }

    it('draws a chart and writes the text seen in it, leaving the grid alone', async () => {
      const result = await exported('bar', [
        chart({
          dataLabels: 'value',
          axisTitles: { category: '달 이름', value: '금액 천원' },
          legend: 'bottom',
        }),
      ])
      expect(result.failed).toBe(0)
      expect(result.stats).toMatchObject({ pictures: 1, skippedVisuals: 0 })
      expect(result.asked).toEqual([])
      expect(result.left).toBe(0)
      for (const text of ['표제목', '분기실적', '매출액', '비용', '일월', '사월', '410', '달이름'])
        expect(result.all, text).toContain(text)
      expect(painted(result, [192, 0, 0])).toBeGreaterThan(2000)
      expect(painted(result, [0, 176, 80])).toBeGreaterThan(1500)
      // Words stay apart, months do not run together.
      const [text] = result.texts
      expect(text).toContain('분기 실적')
      expect(text).not.toMatch(/일월이월/)
    })

    it('draws every kind of chart the desktop draws', async () => {
      const kinds: [string, Chart][] = [
        ['row', { barDirection: 'bar' }],
        ['line', { chartTypes: ['lineChart'] }],
        ['area', { chartTypes: ['areaChart'] }],
        ['radar', { chartTypes: ['radarChart'] }],
        ['pie', { chartTypes: ['pieChart'], dataLabels: 'category-percent' }],
        ['doughnut', { chartTypes: ['doughnutChart'], legend: 'right' }],
        [
          'combo',
          {
            chartTypes: ['barChart', 'lineChart'],
            series: [
              { ...SALES, plot: 'barChart' },
              { ...COSTS, plot: 'lineChart' },
            ],
          },
        ],
        [
          'scatter',
          {
            chartTypes: ['scatterChart'],
            series: [{ ...SALES, categories: ['1', '2', '3', '4'] }],
          },
        ],
      ]
      for (const [name, data] of kinds) {
        const result = await exported(name, [chart(data)])
        expect(result.failed, name).toBe(0)
        expect(result.stats, name).toMatchObject({ pictures: 1, skippedVisuals: 0 })
        expect(result.all, name).toContain('분기실적')
        if (name !== 'scatter' && name !== 'pie' && name !== 'doughnut')
          expect(painted(result, [192, 0, 0]), name).toBeGreaterThan(30)
        if (name !== 'scatter') expect(result.all, name).toContain('삼월')
      }
    })

    it('leaves out what cannot be seen on the chart', async () => {
      const white = await exported('white-title', [
        chart({ title: '흰글비밀', titleStyle: { color: '#ffffff' } }),
      ])
      expect(white.all).toContain('일월')
      expect(white.all).not.toMatch(/흰글|비밀/)

      const long = await exported('long-title', [
        chart({ title: `${'긴제목입니다 '.repeat(12)}끝비밀` }, over(2, 0, 14, 3)),
      ])
      expect(long.all).toContain('긴제목입니다')
      expect(long.all).not.toContain('끝비밀')

      // White letters on a dark chart are seen.
      const dark = await exported('dark', [
        chart({ chartAreaFill: '#1f2937', titleStyle: { color: '#ffffff' } }),
      ])
      expect(dark.all).toContain('분기실적')
    })

    it('hides the cells under it, and is hidden by a picture over it', async () => {
      const cells = Array.from({ length: 12 }, (_, row) => [`셀비밀${row}`, '', '', ''])
      const under = await exported('over-cells', [chart({}, over(2, 0, 11, 6))], cells)
      expect(under.all).toContain('셀비밀1')
      expect(under.all).toContain('셀비밀11')
      for (const row of [2, 5, 9]) expect(under.all).not.toMatch(new RegExp(`셀비밀${row}(?!\\d)`))

      const covered = await exported('under-picture', [
        chart({}),
        { id: 'img', sheetId: 'sheet-1', kind: 'image', anchor: over(2, 1, 5, 5) },
      ])
      expect(covered.stats.pictures).toBe(2)
      expect(covered.all).toContain('일월')
      expect(covered.all).not.toContain('분기실적')
    })

    it('reads a picture file once, when a page needs it, and goes on without a lost one', async () => {
      const image = (id: string, row: number, mediaPath: string): Visual => ({
        id,
        sheetId: 'sheet-1',
        kind: 'image',
        anchor: over(row, 0, row + 4, 3),
        mediaPath,
      })
      const cells = Array.from({ length: 30 }, (_, row) => [`글${row}끝`])
      const result = await exported(
        'files',
        [
          image('one', 2, 'xl/media/image1.png'),
          image('again', 10, 'xl/media/image1.png'),
          image('lost', 18, 'xl/media/image2.jpeg'),
        ],
        cells,
      )
      expect(result.early).toBe(0)
      expect(result.reads).toEqual(['one', 'lost'])
      expect(result.failed + result.stats.skippedVisuals).toBe(1)
      expect(result.stats.pictures).toBe(2)
      // 80 px square in the middle of its 240 px frame: the text beside it is still seen.
      expect(painted(result, [255, 255, 0])).toBeGreaterThan(2 * 100 * 100)
      expect(result.all).toContain('글12끝')
      expect(result.all).toContain('글19끝')
    })

    it('shows on each page the part of the chart that is there', async () => {
      // Pages of about 45 rows: the chart lies over the break.
      const cells = Array.from({ length: 60 }, (_, row) => [row])
      const result = await exported('two-pages', [chart({}, over(40, 0, 58, 6))], cells)
      expect(result.pages.length).toBe(2)
      const [first, second] = result.texts.map(squeeze) as [string, string]
      expect(first).toContain('분기실적')
      expect(second).not.toContain('분기실적')
      expect(second).toContain('일월')
      expect(first).not.toContain('일월')
    })
  },
)
