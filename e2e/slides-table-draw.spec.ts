import { test, expect } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addTable, createBlankPptx, openPptx, savePptx } from '@genoffice/pptx-engine'
import type { TableElement } from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400

/** Two rows of three cells, 2 by 1 inch each, an inch from the corner of the slide */
async function deck(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  addTable(opened, 0, {
    rows: 2,
    cols: 3,
    offset: { x: INCH, y: INCH, cx: 6 * INCH, cy: 2 * INCH },
  })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-table-draw-')), 'table.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}
const tablesOf = async (file: string) =>
  (await openPptx(await readFile(file))).deck.slides[0]!.elements.filter(
    (e): e is TableElement => e.type === 'table',
  )
const cellsOf = (t: TableElement) => t.rows.map((row) => row.filter((c) => !c.merged).length)

test('slides: the table pen divides cells and frames a new table, and the eraser joins them', async () => {
  const file = await deck()
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-table-draw',
    openFile: file,
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    const slide = (await page.locator('.stage-rel').boundingBox())!
    const inch = slide.width / (12192000 / INCH)
    const drag = async (x1: number, y1: number, x2: number, y2: number) => {
      await page.mouse.move(slide.x + x1 * inch, slide.y + y1 * inch)
      await page.mouse.down()
      await page.mouse.move(slide.x + ((x1 + x2) / 2) * inch, slide.y + ((y1 + y2) / 2) * inch)
      await page.mouse.move(slide.x + x2 * inch, slide.y + y2 * inch)
      await page.mouse.up()
    }
    const saved = async () => {
      await page
        .locator('.qa-btn')
        .first()
        .click({ timeout: 1000 })
        .catch(() => {})
      return (await tablesOf(file)).map(cellsOf)
    }

    // the pen comes from the Insert tab too, before there is any table picked
    await page
      .getByText(/^(?:Insert|삽입)$/)
      .first()
      .click()
    await page.getByRole('button', { name: /^(?:Table|표)$/ }).click()
    await page.getByRole('button', { name: /^(?:Draw Table|표 그리기)$/ }).click()
    // two strokes at once: the second finds the table as the first one left it
    await drag(1.6, 1.1, 1.65, 1.9)
    await drag(3.2, 1.5, 4.8, 1.55)
    await expect.poll(saved).toEqual([[4, 1, 3]])
    const pen = page.getByRole('button', { name: /^(?:Draw Table|표 그리기)$/ })
    await expect(pen).toHaveAttribute('aria-pressed', 'true')

    await drag(8, 4, 10, 5)
    await expect.poll(saved).toEqual([[4, 1, 3], [1]])

    await page.getByRole('button', { name: /^(?:Eraser|지우개)$/ }).click()
    await drag(5, 2.2, 5, 2.8)
    await expect.poll(saved).toEqual([[4, 1, 2], [1]])

    // Esc puts it down: a drag moves things again
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: /^(?:Eraser|지우개)$/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await page.locator('.qa-btn').nth(1).click()
    await expect.poll(saved).toEqual([[4, 1, 3], [1]])
  } finally {
    await closeAndSaveVideo(launched, 'slides-table-draw')
  }
})
