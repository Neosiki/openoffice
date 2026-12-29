import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addElement, createBlankPptx, openPptx, savePptx } from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400

async function deckWithShape(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  addElement(opened.deck.slides[0]!, {
    kind: 'rect',
    offset: { x: INCH, y: INCH, cx: 4 * INCH, cy: 2 * INCH },
    paragraphs: [{ runs: [{ text: 'one' }] }],
    fillColor: '#FFD966',
  })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-typing-')), 'typing.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}

/**
 * What is typed on a selected shape goes on after its text, as in PowerPoint, and the first letter of
 * an input method is composed like the ones after it. jsdom composes nothing: only a browser gives a
 * composition up, for a focus that moves on or a caret beside the text.
 */
test('slides: an input method composes from the first letter on a shape and in a new text box', async () => {
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-typing-on-shape',
    openFile: await deckWithShape(),
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    const slide = (await page.locator('.stage-rel').boundingBox())!
    const inch = slide.width / (12192000 / INCH)
    const clickAt = (x: number, y: number) =>
      page.mouse.click(slide.x + x * inch, slide.y + y * inch)

    const cdp = await page.context().newCDPSession(page)
    /** `shown` one after the other as it is typed, then `text` in its place */
    const compose = async (shown: string[], text: string) => {
      for (const s of shown)
        await cdp.send('Input.imeSetComposition', {
          text: s,
          selectionStart: s.length,
          selectionEnd: s.length,
        })
      await cdp.send('Input.insertText', { text })
    }
    const editor = page.locator('.slide-text-editor')
    const typed = () => editor.evaluate((el) => el.textContent)

    await clickAt(1.1, 1.1)
    await expect(page.locator('[data-standby]')).toBeFocused()
    await expect(editor).toHaveCount(0)
    await compose(['ㄱ', '가', '간'], '가')
    await compose(['나'], '나')
    expect(await typed()).toBe('one가나')

    // a line break at the end of the text, and what is typed after it
    await page.keyboard.press('Shift+Enter')
    await compose(['ㄷ', '다'], '다')
    expect(await typed()).toBe('one가나\n다')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)

    // the shape is selected still: Latin letters go the same way, and Enter selects all of it
    await page.keyboard.type('!')
    expect(await typed()).toBe('one가나\n다!')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(editor).toBeVisible()
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('one가나\n다!')
    await page.keyboard.press('Escape')

    await page.locator('.ribbon-tab', { hasText: 'Insert' }).click()
    await page.locator('.ribbon-body button', { hasText: 'Text Box' }).first().click()
    await clickAt(8, 4)
    await expect(editor).toBeFocused()
    await compose(['ㅎ', '하', '한'], '한')
    expect(await typed()).toBe('한')
  } finally {
    await closeAndSaveVideo(launched, 'slides-typing-on-shape')
  }
})
