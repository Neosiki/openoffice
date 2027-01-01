import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addElement,
  addTable,
  createBlankPptx,
  openPptx,
  patchSlideXml,
  savePptx,
} from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400

/** A table on the left and a shape on the right */
async function deck(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  addTable(opened, 0, {
    rows: 2,
    cols: 2,
    offset: { x: INCH, y: INCH, cx: 4 * INCH, cy: 2 * INCH },
  })
  addElement(opened.deck.slides[0]!, {
    kind: 'rect',
    offset: { x: 8 * INCH, y: INCH, cx: 2 * INCH, cy: 2 * INCH },
    fillColor: '#FF0000',
  })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-pattern-')), 'pattern.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}

const press = (page: Page, name: RegExp, nth = 0) =>
  page.getByRole('button', { name }).nth(nth).click()

test('slides: pattern fills, and the bevel, shadow and reflection of a table', async () => {
  const file = await deck()
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-pattern-cell-effects',
    openFile: file,
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    const slide = (await page.locator('.stage-rel').boundingBox())!
    const inch = slide.width / (12192000 / INCH)
    const at = (x: number, y: number) => [slide.x + x * inch, slide.y + y * inch] as const
    const saved = async () => {
      await page
        .locator('.qa-btn')
        .first()
        .click({ timeout: 1000 })
        .catch(() => {})
      return patchSlideXml((await openPptx(await readFile(file))).deck.slides[0]!)
    }

    await page.mouse.click(...at(1.6, 1.4))
    await page.getByText(/^(?:Table Design|테이블 디자인)$/).click()
    await press(page, /^(?:Pattern|무늬)$/)
    await page.locator('.rb-patterns .fp-pattern').nth(6).click()
    // the colors of the pattern there is now can be picked beside it
    await expect(page.locator('.rb-patterns .fp-color-well')).toHaveCount(2)
    await expect.poll(saved).toContain('<a:pattFill prst="pct50">')

    const effect = async (section: RegExp, name: RegExp) => {
      await press(page, /^(?:Effects|효과)$/)
      await press(page, section)
      await page.locator('.rb-fx-items').getByRole('button', { name }).click()
    }
    await effect(/^(?:Cell bevel|셀 입체 효과)/, /^(?:Angle|각지게)$/)
    await expect
      .poll(saved)
      .toContain('<a:cell3D prstMaterial="dkEdge"><a:bevel w="25400" h="25400" prst="angle"/>')
    await effect(/^(?:Shadow|그림자)/, /^(?:Offset: Bottom right|오프셋: 오른쪽 아래)$/)
    await expect.poll(saved).toMatch(/<a:tblPr[^>]*><a:effectLst><a:outerShdw/)
    await effect(/^(?:Reflection|반사)/, /^(?:Half Reflection: Touching|1.2 반사: 터치)$/)
    await expect.poll(saved).toMatch(/<\/a:outerShdw><a:reflection [^>]*\/><\/a:effectLst>/)

    await page.mouse.click(...at(9, 2))
    await page
      .getByText(/^(?:Home|홈)$/)
      .first()
      .click()
    // the group is folded into one button where the window is narrow
    const panes = page.getByRole('button', { name: /^(?:Panes|창)$/ })
    if (await panes.count()) await panes.first().click()
    await press(page, /^(?:Format Pane|서식 창)$/)
    await page.getByRole('radio', { name: /^(?:Pattern fill|무늬 채우기)$/ }).click()
    await expect(page.locator('.format-pane .fp-pattern[aria-pressed="true"]')).toHaveCount(1)
    await page.locator('.format-pane .fp-pattern').last().click()
    await expect
      .poll(saved)
      .toMatch(/<p:sp>.*<a:pattFill prst="solidDmnd"><a:fgClr><a:schemeClr val="accent1"\/>/s)
  } finally {
    await closeAndSaveVideo(launched, 'slides-pattern-cell-effects')
  }
})
