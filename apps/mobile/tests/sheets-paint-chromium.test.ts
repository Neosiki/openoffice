// @vitest-environment node
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SheetPaintOptions } from './fixtures/sheets-paint-chromium'

describe.skipIf(!existsSync(chromium.executablePath()))('The phone sheet as it is painted', () => {
  let browser: Browser
  let script = ''
  let css = ''

  beforeAll(async () => {
    const bundle = await build({
      absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
      entryPoints: ['tests/fixtures/sheets-paint-chromium.ts'],
      bundle: true,
      write: false,
      outdir: 'out',
      format: 'iife',
      loader: { '.svg': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.ttf': 'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"' },
      // the app's own font address in tokens.css
      external: ['genoffice-app:*'],
    })
    css = bundle.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? ''
    script = bundle.outputFiles.find((f) => f.path.endsWith('.js'))!.text
    browser = await chromium.launch()
  }, 120_000)
  afterAll(async () => {
    await browser?.close()
  }, 30_000)

  async function open(pixelRatio: number, options: SheetPaintOptions): Promise<Page> {
    const page = await browser.newPage({
      viewport: { width: 620, height: 480 },
      deviceScaleFactor: pixelRatio,
      hasTouch: true,
      isMobile: true,
    })
    await page.route('http://phone.local/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}#grid{width:620px;height:480px}</style><div id="grid"></div>',
      }),
    )
    await page.goto('http://phone.local/')
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ content: script })
    await page.evaluate((given) => window.sheetPaint.start(given), options)
    return page
  }

  describe('scrolled at a zoom', () => {
    const ZOOMS = [0.85, 0.93, 1.1, 1.37]
    const down = [0.4, 5.37] as const
    const across = [3.31, -1.3] as const

    it.each([
      ['a plain sheet', {}, 1],
      ['frozen panes', { freeze: [2, 2] }, 1],
      ['a right-to-left sheet with frozen panes', { rightToLeft: true, freeze: [2, 2] }, -1],
    ] as const)(
      'shows %s as if it were drawn afresh',
      async (_name, options, side) => {
        const runs = await Promise.all(
          [1.5, 2, 2.125, 3].map(async (pixelRatio) => {
            const page = await open(pixelRatio, options)
            const seen: { at: string; moved: number; changed: number }[] = []
            for (const zoom of ZOOMS) {
              for (const [x, y] of [down, across]) {
                const step = [x * side, y] as const
                const { moved, changed } = await page.evaluate(
                  ([ratio, by]) => window.sheetPaint.scrollAt(ratio, by),
                  [zoom, step] as const,
                )
                seen.push({ at: `${pixelRatio} at ${zoom}, ${step.join(' ')}`, moved, changed })
              }
            }
            await page.close()
            return seen
          }),
        )
        const seen = runs.flat()
        expect(seen.filter(({ moved }) => moved < 100)).toEqual([])
        // Percent of the picture. It was up to 16 before; a row of text whose baseline falls on half
        // a pixel may still be drawn a pixel lower as a whole, which is 0.4.
        expect(seen.filter(({ changed }) => changed > 1)).toEqual([])
      },
      180_000,
    )

    it('would tear without the alignment (Univer 0.25.1)', async () => {
      const page = await open(1.5, { bare: true })
      const { changed } = await page.evaluate(() => window.sheetPaint.scrollAt(0.93, [0.4, 5.37]))
      await page.close()
      expect(changed).toBeGreaterThan(1)
    }, 60_000)
  })

  describe('in the dark theme', () => {
    const cell = (v: string, bg: string | null, cl: string | null) => ({
      v,
      s: { ...(bg ? { bg: { rgb: bg } } : {}), ...(cl ? { cl: { rgb: cl } } : {}) },
    })
    const rows: [fill: string | null, text: string | null][] = [
      [null, null],
      ['#FFFFFF', '#000000'],
      ['#FFFF00', null],
      ['#FFC000', '#000000'],
      ['#92D050', '#000000'],
      [null, '#0000FF'],
      ['#FFFF00', '#FFFF00'],
    ]
    const rich = {
      p: {
        id: 'rich',
        documentStyle: {},
        body: {
          dataStream: 'black red\r\n',
          textRuns: [
            { st: 0, ed: 6, ts: { cl: { rgb: '#000000' } } },
            { st: 6, ed: 9, ts: { cl: { rgb: '#FF0000' } } },
          ],
          paragraphs: [{ startIndex: 9 }],
        },
      },
      s: { bg: { rgb: '#FFFF00' } },
    }
    const cells = rows.map(([fill, text], row) => [
      cell('합계', fill, text),
      cell('123', fill, text),
      ...(row === 2 ? [rich] : []),
    ])

    let page: Page
    beforeAll(async () => {
      page = await open(2, { dark: true, cells })
    }, 60_000)
    afterAll(() => page?.close())
    const colors = (row: number, column = 0) =>
      page.evaluate(([r, c]) => window.sheetPaint.colors(r, c), [row, column] as const)

    it('draws dark text on yellow, orange and light green', async () => {
      expect((await colors(2)).slice(0, 2)).toEqual(['#b4b524', '#000000'])
      expect((await colors(3)).slice(0, 2)).toEqual(['#d9a324', '#000000'])
      expect((await colors(4)).slice(0, 2)).toEqual(['#81b84c', '#000000'])
      // each run of a cell with several colours on its own
      expect(await colors(2, 2)).toContain('#000000')
      expect(await colors(2, 2)).not.toContain('#ffffff')
    })

    it('shows a white cell as an empty one, and hidden text stays hidden', async () => {
      expect((await colors(0)).slice(0, 2)).toEqual(['page', '#ffffff'])
      expect((await colors(1)).slice(0, 2)).toEqual(['#1f2124', '#ffffff'])
      const [red, green, blue] = [1, 3, 5].map(
        (at) => (color: string) => parseInt(color.slice(at, at + 2), 16),
      )
      for (const color of await colors(6)) {
        expect(Math.abs(red!(color) - 0xb4)).toBeLessThan(3)
        expect(Math.abs(green!(color) - 0xb5)).toBeLessThan(3)
        expect(Math.abs(blue!(color) - 0x24)).toBeLessThan(3)
      }
    })

    it('draws the gridlines in their own colour', async () => {
      const line = await page.evaluate(() => window.sheetPaint.lineBelow(9, 4))
      expect(line.slice(0, 2).sort()).toEqual(['#4e5565', 'page'])
    })

    it('uses the same colours in the cell that is edited', async () => {
      const edited = (row: number) => page.evaluate((r) => window.sheetPaint.edit(r, 0), row)
      expect((await edited(2)).slice(0, 2)).toEqual(['#b4b524', '#000000'])
      expect((await edited(5)).slice(0, 2)).toEqual(
        (await colors(5)).slice(0, 2).map((color) => (color === 'page' ? '#1f2124' : color)),
      )
    })

    it('leaves no box behind the text of the formula bar', async () => {
      const bar = (await page.evaluate(() => window.sheetPaint.formulaBar()))!
      expect(bar.blend).toBe('lighten')
      // the same pixel with the canvas and without it
      const clip = { x: bar.x, y: bar.y, width: 2, height: 2 }
      const shown = await page.screenshot({ clip })
      await page.addStyleTag({ content: '[data-u-comp="formula-bar"] canvas{opacity:0}' })
      expect(shown.equals(await page.screenshot({ clip }))).toBe(true)
    })

    it('turns the text dark on a fill a conditional format gives', async () => {
      const kept = await page.evaluate(() => window.sheetPaint.kept())
      await page.evaluate(() => window.sheetPaint.fillByRule('B1:B1', '#FFC000'))
      expect((await colors(0, 1)).slice(0, 2)).toEqual(['#d9a324', '#000000'])
      expect(await page.evaluate(() => window.sheetPaint.kept())).toEqual(kept)
    })

    it('follows the theme when it changes while the sheet is open', async () => {
      await page.evaluate(() => window.sheetPaint.setDark(false))
      expect((await colors(2)).slice(0, 2)).toEqual(['#ffff00', '#000000'])
      await page.evaluate(() => window.sheetPaint.setDark(true))
      expect((await colors(2)).slice(0, 2)).toEqual(['#b4b524', '#000000'])
    })

    it('keeps its colours out of the workbook, whatever is done with the cells', async () => {
      const [dark, light] = await Promise.all(
        [true, false].map(async (on) => {
          const sheet = await open(2, { dark: on, cells })
          const before = await sheet.evaluate(() => window.sheetPaint.kept())
          for (const a1 of ['A3', 'C3', 'A6']) {
            await sheet.evaluate((at) => window.sheetPaint.openEditor(at), a1)
            await sheet.keyboard.type('x')
            await sheet.evaluate(() => window.sheetPaint.closeEditor())
          }
          const copied = await sheet.evaluate(() => window.sheetPaint.copied('A3:C3'))
          await sheet.evaluate(() => window.sheetPaint.insertRowBelow(2))
          const after = await sheet.evaluate(() => window.sheetPaint.kept())
          await sheet.close()
          return { before, copied, after }
        }),
      )
      expect(dark!.after).not.toEqual(dark!.before)
      expect(dark).toEqual(light)
      // the new row took the fill of the one above
      expect(JSON.stringify(dark!.after)).toMatch(/"at":"3,0"[^}]*#FFFF00/)
    }, 60_000)
  })
})
