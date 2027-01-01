import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addElement,
  createBlankPptx,
  openPptx,
  patchSlideXml,
  savePptx,
} from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400

async function deck(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  addElement(opened.deck.slides[0]!, {
    kind: 'rect',
    offset: { x: 3 * INCH, y: 2 * INCH, cx: 6 * INCH, cy: 2 * INCH },
    fillColor: '#FFF2CC',
    paragraphs: [{ runs: [{ text: 'Wave', fontSize: 40 }] }],
  })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-textfx-')), 'textfx.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}

test('slides: text effects of the ribbon, and the handle of a transform', async () => {
  const file = await deck()
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-text-effects',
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
    const button = (name: RegExp, within: Page | ReturnType<Page['locator']> = page) =>
      within.getByRole('button', { name })
    const effect = async (section: RegExp, name: RegExp, nth = 0) => {
      await button(/^(?:Text Effects|텍스트 효과)$/).click()
      await button(section).click()
      await button(name, page.locator('.rb-fx-items')).nth(nth).click()
    }

    await page.mouse.click(...at(3.4, 2.3))
    await page.getByText(/^(?:Shape Tools|도형 도구)$/).click()

    await effect(/^(?:Transform|변환)/, /^(?:Wave 1|물결: 아래로)$/)
    await expect.poll(saved).toContain('<a:prstTxWarp prst="textWave1">')

    // the handle of the wave is on the left edge, an eighth of the height down
    await page.mouse.move(...at(3, 2.25))
    await page.mouse.down()
    await page.mouse.move(...at(3, 2.32), { steps: 4 })
    await page.mouse.move(...at(3, 2.4), { steps: 4 })
    await page.mouse.up()
    await expect
      .poll(saved)
      .toMatch(/prst="textWave1"><a:avLst><a:gd name="adj1" fmla="val (?:19|20)\d{3}"/)

    await effect(/^(?:Reflection|반사)/, /^(?:Half Reflection: Touching|1.2 반사: 터치)$/)
    await expect.poll(saved).toMatch(/<a:rPr[^>]*>.*<a:reflection [^>]*endPos="58000"/)
    await effect(/^(?:Bevel|입체 효과)/, /^(?:Angle|각지게)$/)
    await expect.poll(saved).toMatch(/<a:sp3d extrusionH="57150"><a:bevelT [^>]*prst="angle"/)

    await button(/^(?:Text Outline|텍스트 윤곽선)$/).click()
    await button(/^1.5 pt$/).click()
    await expect.poll(saved).toContain('<a:ln w="19050">')

    // one undo takes back one pick
    await page.keyboard.press('Control+z')
    await expect.poll(saved).not.toContain('<a:ln w="19050">')
    await effect(/^(?:Transform|변환)/, /^(?:No Transform|변환 없음)$/)
    await expect.poll(saved).not.toContain('textWave1')

    // a pick right behind a save is not in that file: the Save button stays on for it
    await effect(/^(?:Transform|변환)/, /^(?:Wave 1|물결: 아래로)$/)
    const save = page.locator('.qa-btn').first()
    await expect(save).toBeEnabled()
    await button(/^(?:Text Effects|텍스트 효과)$/).click()
    await button(/^(?:Transform|변환)/).click()
    await button(/^(?:No Transform|변환 없음)$/, page.locator('.rb-fx-items')).evaluate((item) => {
      document.querySelector<HTMLElement>('.qa-btn')!.click()
      ;(item as HTMLElement).click()
    })
    await expect.poll(saved).not.toContain('textWave1')
  } finally {
    await closeAndSaveVideo(launched, 'slides-text-effects')
  }
})
