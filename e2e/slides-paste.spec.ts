import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addElement,
  createBlankPptx,
  openPptx,
  savePptx,
  setElementTextBodyProps,
} from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400
const PAGE =
  '<h2 style="font-size:40px;color:#1a5fb4">Head</h2><p>plain <b>bold</b></p><ul><li>one<ul><li>two</li></ul></li></ul>'

async function deckWithBox(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  const slide = opened.deck.slides[0]!
  addElement(slide, {
    kind: 'textbox',
    offset: { x: INCH, y: INCH, cx: 5 * INCH, cy: 1.2 * INCH },
    paragraphs: [{ runs: [{ text: 'AZ', fontSize: 28 }] }],
  })
  setElementTextBodyProps(slide, slide.elements.at(-1)!.id, { autofit: 'shrink' })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-paste-')), 'paste.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}

/**
 * What another program copied is pasted as the text of the box, and a box that shrinks its text does
 * so while it is typed in, by the step it is saved with. Only a browser lays the text out.
 */
test('slides: outside text pasted in a box, and a box that shrinks while it is typed in', async () => {
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-paste',
    openFile: await deckWithBox(),
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    const slide = (await page.locator('.stage-rel').boundingBox())!
    const inch = slide.width / (12192000 / INCH)
    const editor = page.locator('.slide-text-editor')

    await page.mouse.dblclick(slide.x + 1.2 * inch, slide.y + 1.3 * inch)
    await expect(editor).toBeVisible()
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
    await page.keyboard.press('ArrowRight')
    await editor.evaluate((el, html) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/html', html)
      clipboardData.setData('text/plain', 'Head')
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      )
    }, PAGE)
    const lines = () => editor.evaluate((el) => [...el.children].map((p) => p.textContent))
    expect(await lines()).toEqual(['AHead', 'plain bold', 'one', 'two', 'Z'])
    const sizes = await editor.evaluate((el) => [
      ...new Set(
        [...el.querySelectorAll('span')].map((span) => window.getComputedStyle(span).fontSize),
      ),
    ])
    expect(sizes).toHaveLength(1)

    // smaller now than it was opened, and inside its box
    const shown = () =>
      editor.evaluate((el) => ({
        zoom: Number(window.getComputedStyle(el.children[0]!).zoom),
        over: (el as HTMLElement).offsetHeight - el.parentElement!.offsetHeight,
      }))
    await expect.poll(async () => (await shown()).zoom).toBeLessThan(1)
    expect((await shown()).over).toBeLessThanOrEqual(1)

    // one step back takes all of it out, and the text is as large as it was
    await page.keyboard.press(`${mod}+z`)
    expect(await lines()).toEqual(['AZ'])
    await expect.poll(async () => (await shown()).zoom).toBe(1)
  } finally {
    await closeAndSaveVideo(launched, 'slides-paste')
  }
})
