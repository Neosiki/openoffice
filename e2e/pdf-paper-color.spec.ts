import { test, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { copyFile, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

// View tab > Paper color: what the page looks like on screen, read from the pixels of the built app.

const FIXTURE = join(__dirname, '../apps/pdf/tests/fixtures/plain-sample.pdf')
const WHITE = [255, 255, 255]
const CREAM = [246, 238, 219]
const BLACK = [0, 0, 0]

/** The color on screen at a point of an element, in px from its left and bottom edges. */
async function colorAt(page: Page, target: Locator, right: number, bottom: number) {
  const box = (await target.boundingBox())!
  const png = await page.screenshot({
    clip: { x: box.x + box.width - right, y: box.y + box.height - bottom, width: 2, height: 2 },
  })
  return page.evaluate(
    async (bytes) => {
      const picture = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')!
      context.drawImage(picture, 0, 0)
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
    },
    [...png],
  )
}

test('PDF pages take the paper color chosen on the View tab, the file does not', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-pdf-paper-'))
  const pdfPath = join(dir, 'paper.pdf')
  await copyFile(FIXTURE, pdfPath)
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'pdf-paper-color',
    openFile: pdfPath,
  })
  try {
    const pdf = await waitForPageWithUrl(launched.app, '://pdf/')
    const sheet = pdf.locator('.pdf-page').first()
    await expect(sheet.locator('.pdf-page-content canvas').first()).toBeVisible({ timeout: 30_000 })
    const viewTab = pdf.locator('.ribbon-tab:not(.ribbon-tab-context)', {
      hasText: /^(View|보기|视图)$/,
    })
    const choose = async (color: string) => {
      const button = pdf.locator('[data-action="paper-color"]')
      // clicking the tab that is already open folds the ribbon
      if (!(await button.isVisible())) await viewTab.click()
      await button.click()
      await pdf.locator(`.pdf-paper-choice[data-paper="${color}"]`).click()
    }
    // the left margin of the page, clear of its text
    const paper = async () => {
      const width = (await sheet.boundingBox())!.width
      const shown = (await pdf.locator('.pdf-scroll').boundingBox())!
      const top = (await sheet.boundingBox())!
      return colorAt(pdf, sheet, width - 12, top.y + top.height - shown.y - 60)
    }

    await expect.poll(paper).toEqual(WHITE)
    await choose('cream')
    await expect.poll(paper).toEqual(CREAM)

    await test.step('the box a text is typed in has the same paper', async () => {
      await pdf
        .locator('.ribbon-tab:not(.ribbon-tab-context)', { hasText: /^(Edit|편집|编辑)$/ })
        .click()
      await pdf.locator('button.rb-big', { hasText: /^(Edit text|텍스트 편집|编辑文字)$/ }).click()
      await pdf.locator('.textLayer span', { hasText: /\w/ }).first().click()
      const input = pdf.locator('.pdf-textedit-input').first()
      await expect(input).toBeVisible()
      await expect.poll(() => colorAt(pdf, input, 5, 5)).toEqual(CREAM)
      await pdf.keyboard.press('Escape')
      await expect(input).toHaveCount(0)
    })

    await test.step('the page grid follows', async () => {
      await viewTab.click()
      const grid = pdf.locator('button.rb-big[aria-pressed]', {
        hasText: /Page grid|페이지 모아 보기|页面网格/,
      })
      await grid.click()
      const box = pdf.locator('.pdf-grid-box').first()
      await expect(box.locator('canvas').first()).toBeVisible()
      await expect.poll(() => colorAt(pdf, box, 10, 10)).toEqual(CREAM)
      await grid.click()
      await expect(sheet).toBeVisible()
    })

    await choose('dark')
    await expect.poll(paper).toEqual(BLACK)
    await choose('white')
    await expect.poll(paper).toEqual(WHITE)

    // looking is not editing
    expect((await readFile(pdfPath)).equals(await readFile(FIXTURE))).toBe(true)
  } finally {
    await closeAndSaveVideo(launched, 'pdf-paper-color')
  }
})
