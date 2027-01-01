/**
 * A press on a font in the HWP editor's font menu changes the font, also when the browser hands
 * the editor the pressed entry as an object of the app page around it. That happens now and then
 * by itself (the entry's script object is dropped and made again); here the app page makes the
 * entry, so it happens every time. The menu used to take the press for one outside, close, and
 * leave the text in its old font (#1367).
 */
import { test, expect } from '@playwright/test'
import { copyFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

// on a PC without the font (the CI's Linux) the menu marks its entry
const FONT = '맑은 고딕'
const ENTRY = new RegExp(`^${FONT}(PC에 없음)?$`)
const BLANK = join(__dirname, '..', 'apps/hwp/src/renderer/assets/blank.hwp')

test('a font pressed in the font menu is taken, whichever page its entry came from', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'ieum-font-menu-')), 'font.hwp')
  await copyFile(BLANK, file)
  const launched = await launchShell({
    onboardingSeen: true,
    lang: 'ko',
    openFile: file,
    videoDir: 'hwp-font-menu-press',
    recordVideo: false,
  })
  try {
    const hwp = await waitForPageWithUrl(launched.app, '://hwp/')
    await hwp.waitForSelector('.hwp-app[data-phase="ready"]', { timeout: 90_000 })
    const frame = hwp.frameLocator('.hwp-editor-host iframe')
    const fontBox = frame.locator('#font-name')
    const menu = frame.locator('.font-picker-menu')
    // layers lie over the page, so it is pressed by its place: near its left edge, beside the menu
    const pressPage = async () => {
      const page = (await frame.locator('.document-page-canvas').first().boundingBox())!
      await hwp.mouse.click(page.x + 20, page.y + 300)
    }
    await pressPage()
    await expect(fontBox).toHaveValue('함초롬바탕')

    await fontBox.click()
    await expect(menu).toBeVisible()
    await frame.locator('.font-picker-category[data-category="all"]').click()
    // the app page's own button, put where the font's entry stood
    const ownObject = await frame
      .locator('.font-picker-option')
      .filter({ hasText: ENTRY })
      .evaluate((entry: HTMLElement) => {
        const made = window.parent.document.createElement('button')
        made.className = entry.className
        made.textContent = entry.textContent
        made.addEventListener('click', () => entry.click())
        entry.replaceWith(made)
        made.scrollIntoView({ block: 'center' })
        return Object.prototype.isPrototypeOf.call(Node.prototype, made)
      })
    expect(ownObject).toBe(false)

    const place = (await frame
      .locator('.font-picker-option')
      .filter({ hasText: ENTRY })
      .boundingBox())!
    await hwp.mouse.move(place.x + 30, place.y + place.height / 2)
    await hwp.mouse.down()
    await expect(menu).toBeVisible()
    await hwp.mouse.up()
    await expect(menu).toHaveCount(0)
    await expect(fontBox).toHaveValue(FONT)

    // a press outside still closes the menu and changes nothing
    await fontBox.click()
    await expect(menu).toBeVisible()
    await pressPage()
    await expect(menu).toHaveCount(0)
  } finally {
    await closeAndSaveVideo(launched, 'hwp-font-menu-press')
  }
})
