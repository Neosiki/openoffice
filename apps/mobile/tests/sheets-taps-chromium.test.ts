// @vitest-environment node
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, type Browser, type CDPSession, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { SheetTapsPage } from './fixtures/sheets-taps-chromium'

type Point = readonly [x: number, y: number]

describe.skipIf(!existsSync(chromium.executablePath()))('Fingers on the phone sheet', () => {
  let browser: Browser
  let page: Page
  let cdp: CDPSession

  beforeAll(async () => {
    const bundle = await build({
      absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
      entryPoints: ['tests/fixtures/sheets-taps-chromium.ts'],
      bundle: true,
      write: false,
      outdir: 'out',
      format: 'iife',
      loader: { '.svg': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.ttf': 'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    browser = await chromium.launch()
    page = await browser.newPage({
      viewport: { width: 412, height: 800 },
      hasTouch: true,
      isMobile: true,
    })
    await page.route('http://phone.local/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}#grid{width:412px;height:700px}</style><div id="grid"></div>',
      }),
    )
    await page.goto('http://phone.local/')
    const css = bundle.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? ''
    await page.addStyleTag({ content: css })
    await page.addScriptTag({
      content: bundle.outputFiles.find((f) => f.path.endsWith('.js'))!.text,
    })
    await page.evaluate(() => window.sheetTaps.start())
    cdp = await page.context().newCDPSession(page)
  }, 120_000)
  afterAll(async () => {
    await browser?.close()
  }, 30_000)
  afterEach(async () => {
    await page.evaluate(async () => {
      window.sheetTaps.refuse(false)
      if (window.sheetTaps.editing()) await window.sheetTaps.close(false)
      window.sheetTaps.select('A1')
    })
    // so that the next tap does not become a second one
    await page.waitForTimeout(650)
  })

  const on = <T>(run: (taps: SheetTapsPage) => T): Promise<T> =>
    page.evaluate(`(${run.toString()})(window.sheetTaps)`) as Promise<T>
  /** A point of a cell, as shares of its width and height. */
  const at = async (row: number, column: number, across = 0.5, down = 0.5): Promise<Point> => {
    const box = await page.evaluate(([r, c]) => window.sheetTaps.box(r, c), [row, column] as const)
    return [box.x + box.width * across, box.y + box.height * down]
  }
  const finger = async (points: readonly Point[]) => {
    const [first, ...rest] = points.map(([x, y]) => ({ x, y }))
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first!] })
    for (const point of rest) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const tap = (point: Point) => finger([point])
  const tapTwice = async ([x, y]: Point, beside: Point = [0, 0]) => {
    await tap([x, y])
    await page.waitForTimeout(60)
    await tap([x + beside[0], y + beside[1]])
    await page.waitForTimeout(150)
  }
  /** Holds a finger still until the menu is there, then lifts it. */
  const hold = async ([x, y]: Point, thenTo: readonly Point[] = []) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await page.waitForTimeout(650)
    for (const [toX, toY] of thenTo) {
      const point = { x: toX, y: toY }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(200)
  }
  const menu = () => on((taps) => taps.menu())
  const editing = () => on((taps) => taps.editing())
  const selected = () => on((taps) => taps.selected())

  it.each([
    ['the same place twice', [0, 0]],
    ['a few px apart, as a fingertip does', [6, 4]],
    ['just over the edge of the next row', [2, 12]],
  ] as const)('opens a cell tapped at %s', async (_name, beside) => {
    await tapTwice(await at(6, 3), beside)
    expect(await editing()).toBe('D7')
  })

  it.each([
    ['the left end', 6, 3, 0.05, 'D7'],
    ['the right end', 6, 3, 0.95, 'D7'],
    ['the middle of a column narrower than its handles', 6, 1, 0.5, 'B7'],
  ])('opens a cell tapped twice at %s', async (_name, row, column, across, cell) => {
    await tapTwice(await at(row, column, across))
    expect(await editing()).toBe(cell)
  })

  it('opens the cell under the finger, not the one whose handle reaches there', async () => {
    await on((taps) => taps.select('D7'))
    await tapTwice(await at(7, 3, 0.9))
    expect(await editing()).toBe('D8')
  })

  it.each([
    ['below', 7, 3, 0.9, 'D8'],
    ['on the right', 6, 4, 0.1, 'E7'],
    ['above', 5, 3, 0.1, 'D6'],
  ])(
    'selects the cell %s, where the handle of the selected one reaches',
    async (_name, row, column, across, cell) => {
      await tap(await at(6, 3))
      await page.waitForTimeout(400)
      await tap(await at(row, column, across))
      await page.waitForTimeout(100)
      expect(await selected()).toEqual({ a1: cell, framed: true })
      expect(await editing()).toBeNull()
    },
  )

  it('keeps a range whose handle is only touched', async () => {
    await on((taps) => taps.select('C4:D7'))
    await tap(await at(7, 4, 0.02, 0.1))
    await page.waitForTimeout(100)
    expect((await selected()).a1).toBe('C4:D7')
  })

  it.each([
    ['in the middle', 6, 3, 0.5, 0.5, 'D7'],
    ['at its left end', 6, 3, 0.2, 0.5, 'D7'],
    ['of a column narrower than its handles', 6, 1, 0.5, 0.5, 'B7'],
  ])('opens the menu of the selected cell held %s', async (_n, row, column, across, down, cell) => {
    await tap(await at(row, column))
    await page.waitForTimeout(400)
    await hold(await at(row, column, across, down))
    expect(await menu()).toEqual({ cell, selected: cell })
    expect(await selected()).toEqual({ a1: cell, framed: true })
  })

  it('opens the menu of the cell held next to the selected one', async () => {
    await tap(await at(6, 3))
    await page.waitForTimeout(400)
    await hold(await at(7, 3, 0.7))
    expect(await menu()).toEqual({ cell: 'D8', selected: 'D8' })
    expect(await selected()).toEqual({ a1: 'D8', framed: true })
  })

  it('keeps the range one of whose corner cells is held', async () => {
    await on((taps) => taps.select('C4:D7'))
    await hold(await at(6, 3, 0.7))
    expect(await menu()).toEqual({ cell: 'D7', selected: 'C4:D7' })
    expect((await selected()).a1).toBe('C4:D7')
  })

  it('leaves the dot of a handle to dragging, however long it is held first', async () => {
    await on((taps) => taps.select('C4:D7'))
    const from = await at(6, 3, 1, 1)
    await hold(from, [await at(7, 3, 1, 1), await at(8, 3, 1, 1), await at(9, 3, 0.9, 0.5)])
    expect(await menu()).toBeNull()
    expect(await on((taps) => taps.dragged())).toEqual([3, 2, 9, 3])
  })

  describe('pasting where the page may not read the clipboard (Android)', () => {
    const COPY = 'univer.command.copy'
    const PASTE = 'univer.command.paste'
    const run = (id: string) => page.evaluate((name) => window.sheetTaps.command(name), id)
    const phone = (text: string | null) =>
      page.evaluate((held) => window.sheetTaps.clipboard(held), text)
    const values = (a1: string) => page.evaluate((range) => window.sheetTaps.values(range), a1)
    const select = (a1: string) => page.evaluate((range) => window.sheetTaps.select(range), a1)

    beforeAll(async () => {
      await page.evaluate(() => {
        // Android's web view offers the clipboard and refuses to read it
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            write: async () => undefined,
            writeText: async () => undefined,
            read: () => Promise.reject(new DOMException('Read permission denied.')),
            readText: () => Promise.reject(new DOMException('Read permission denied.')),
          },
        })
      })
    })

    it('says so when there is nothing to paste', async () => {
      await phone('')
      const before = await on((taps) => taps.nothing())
      await select('A40')
      expect(await run(PASTE)).toBe(false)
      expect((await on((taps) => taps.nothing())) - before).toBe(1)
    })

    it('pastes the row that was copied here', async () => {
      await on((taps) => taps.fill([[1, '교육', 'x']]))
      await select('A1:C1')
      expect(await run(COPY)).toBe(true)
      await phone('1\t교육\tx')
      await select('A20')
      expect(await run(PASTE)).toBe(true)
      expect(await values('A20:C20')).toEqual([[1, '교육', 'x']])
      expect(await on((taps) => taps.pasteButton())).toBe(false)
    })

    it('pastes only the values of it', async () => {
      await select('A22')
      expect(await run('sheet.command.paste-value')).toBe(true)
      expect(await values('A22:C22')).toEqual([[1, '교육', 'x']])
    })

    it('pastes what another app copied since', async () => {
      await phone('a<b\t2\nc\t&amp;')
      await select('A24')
      expect(await run(PASTE)).toBe(true)
      expect(await values('A24:B25')).toEqual([
        ['a<b', 2],
        ['c', '&amp;'],
      ])
      await phone('한 칸')
      await select('A27')
      expect(await run(PASTE)).toBe(true)
      expect(await values('A27:B27')).toEqual([['한 칸', null]])
    })

    it('still has the last copy when the phone will not say what it holds', async () => {
      await phone(null)
      await select('A29')
      expect(await run(PASTE)).toBe(true)
      expect(await values('A29:C29')).toEqual([[1, '교육', 'x']])
    })
  })

  it('does not open a cell after two swipes from the same place', async () => {
    const [x, y] = await at(12, 3)
    const swipe: Point[] = [0, 15, 30, 45, 60].map((up) => [x, y - up])
    await finger(swipe)
    await page.waitForTimeout(60)
    await finger(swipe)
    await page.waitForTimeout(150)
    expect(await editing()).toBeNull()
    await page.waitForTimeout(700)
    await finger([...swipe].reverse().flatMap((p) => [p, p]))
    await page.waitForTimeout(700)
  })

  it('asks once when the document is only read', async () => {
    await on((taps) => taps.refuse(true))
    const before = await on((taps) => taps.asked())
    await tapTwice(await at(6, 3))
    expect(await editing()).toBeNull()
    expect((await on((taps) => taps.asked())) - before).toBe(1)
  })

  it.each([
    ['kept', true, 'D8'],
    ['dropped', false, 'D7'],
  ])('shows where one is after an edit was %s', async (_name, save, cell) => {
    await tapTwice(await at(6, 3))
    await page.evaluate((keep) => window.sheetTaps.close(keep), save)
    expect(await selected()).toEqual({ a1: cell, framed: true })
  })

  it('lets the keyboard come for an edit only, also after the first one', async () => {
    const input = () => on((taps) => taps.input())
    await tap(await at(6, 3))
    await page.waitForTimeout(400)
    expect(await input()).toEqual({ focused: true, keyboard: false })
    await tapTwice(await at(6, 3))
    expect(await input()).toEqual({ focused: true, keyboard: true })
    await on((taps) => taps.close(true))
    // up for the next cell, should one type on; there is no keyboard here, so it counts as put away
    expect((await input()).keyboard).toBe(true)
    await tap(await at(9, 3))
    await page.waitForTimeout(400)
    expect(await input()).toEqual({ focused: true, keyboard: false })
    await tapTwice(await at(9, 3))
    expect(await input()).toEqual({ focused: true, keyboard: true })
  })

  it('leaves the keyboard up while it is there', async () => {
    await tapTwice(await at(6, 3))
    await page.setViewportSize({ width: 412, height: 480 })
    await on((taps) => taps.close(true))
    await tap(await at(8, 3))
    await page.waitForTimeout(300)
    expect((await on((taps) => taps.input())).keyboard).toBe(true)
    await page.setViewportSize({ width: 412, height: 800 })
    await page.waitForTimeout(700)
    await tap(await at(9, 3))
    await page.waitForTimeout(300)
    expect((await on((taps) => taps.input())).keyboard).toBe(false)
  })

  it('shows where one is after a jump, before the sheet was ever touched', async () => {
    const fresh = await page.evaluate(() => {
      window.sheetTaps.select('C9')
      return window.sheetTaps.selected()
    })
    expect(fresh).toEqual({ a1: 'C9', framed: true })
  })

  it('moves the box one types in with the cell when the sheet makes room for the keyboard', async () => {
    const seen = await page.evaluate(() => {
      const bottom = document.getElementById('grid')!.getBoundingClientRect().bottom
      let row = 0
      while (window.sheetTaps.box(row + 1, 3).y + 60 < bottom) row += 1
      return row
    })
    await tapTwice(await at(seen, 3))
    expect(await editing()).toBe(`D${seen + 1}`)
    // the keyboard comes
    await page.evaluate(() => {
      document.getElementById('grid')!.style.height = '420px'
      window.dispatchEvent(new Event('resize'))
    })
    await page.waitForTimeout(400)
    const [box, typing] = await page.evaluate(
      (row) => [window.sheetTaps.box(row, 3), window.sheetTaps.typingBox()] as const,
      seen,
    )
    expect(box.y + box.height).toBeLessThan(420)
    expect(typing).not.toBeNull()
    expect(Math.abs(typing!.y - box.y)).toBeLessThan(3)
    expect(Math.abs(typing!.x - box.x)).toBeLessThan(3)
    await page.evaluate(() => {
      document.getElementById('grid')!.style.height = '700px'
      window.dispatchEvent(new Event('resize'))
    })
  })
})
