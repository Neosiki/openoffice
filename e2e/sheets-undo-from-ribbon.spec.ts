import { test, expect } from '@playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

interface Facade {
  getActiveWorkbook(): {
    getActiveSheet(): {
      getRange(a1: string): {
        activate(): unknown
        getCellData(): { v?: unknown } | null
        getCellStyleData(): { ht?: number | null; bd?: object | null } | null
      }
    }
  } | null
}

const CENTER = 2

/** Univer takes shortcuts only from inside the grid, and a pressed ribbon button keeps the focus. */
test('sheets: Ctrl+Z undoes what a ribbon button just did, one step at a time', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'genoffice-ribbon-undo-'))
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'sheets-undo-from-ribbon',
    env: { GENOFFICE_DEBUG_HOOKS: '1' },
  })
  try {
    const { app, page } = launched
    await app.evaluate(({ app: electronApp }, dir) => {
      electronApp.setPath('documents', dir)
    }, scratch)
    await page.locator('.quick-card').nth(1).click()
    const sheets = await waitForPageWithUrl(app, '://sheets/')
    await sheets.waitForFunction(
      () =>
        (
          window as unknown as { __genofficeDebug?: { univerAPI?: Facade } }
        ).__genofficeDebug?.univerAPI?.getActiveWorkbook() != null,
      null,
      { timeout: 30_000 },
    )
    await sheets.waitForTimeout(1_500)

    const grid = await sheets.evaluate(() => {
      for (const canvas of document.querySelectorAll('canvas')) {
        const rect = canvas.getBoundingClientRect()
        if (rect.width > 500 && rect.height > 300) return { x: rect.x, y: rect.y }
      }
      return null
    })
    if (!grid) throw new Error('worksheet canvas not found')
    // cell centers: 46px row header, 24px column header, 20px rows
    const clickA = (row: number): Promise<void> =>
      sheets.mouse.click(grid.x + 46 + 43, grid.y + 24 + 10 + 20 * (row - 1))

    /** Text, alignment and borders of A1. */
    const a1 = (): Promise<string> =>
      sheets.evaluate((center) => {
        const range = (
          window as unknown as { __genofficeDebug: { univerAPI: Facade } }
        ).__genofficeDebug.univerAPI
          .getActiveWorkbook()!
          .getActiveSheet()
          .getRange('A1')
        const style = range.getCellStyleData()
        return [
          range.getCellData()?.v ?? '-',
          style?.ht === center ? 'centered' : '-',
          style?.bd && Object.keys(style.bd).length > 0 ? 'bordered' : '-',
        ].join(' ')
      }, CENTER)
    const expectA1 = (state: string): Promise<void> =>
      expect.poll(a1, { timeout: 5_000 }).toBe(state)
    /** Holds after the key had time to act a second time. */
    const expectSettledA1 = async (state: string): Promise<void> => {
      await expectA1(state)
      await sheets.waitForTimeout(300)
      expect(await a1()).toBe(state)
    }

    await clickA(1)
    await sheets.keyboard.type('one', { delay: 30 })
    await sheets.keyboard.press('Enter')
    // Not a click: soon after the first it would open the cell for editing.
    await sheets.keyboard.press('ArrowUp')
    await expectA1('one - -')

    // A button: the format goes, the text typed before it stays.
    const center = sheets.getByRole('button', { name: 'Align center' })
    await center.click()
    await expectA1('one centered -')
    await sheets.keyboard.press('Control+z')
    await expectSettledA1('one - -')
    await sheets.keyboard.press('Control+y')
    await expectSettledA1('one centered -')

    // A pick from a menu, whose option is gone from the page by then.
    await sheets.getByRole('button', { name: 'Borders', exact: true }).click()
    await sheets.getByRole('option', { name: 'All borders' }).click()
    await expectA1('one centered bordered')
    await sheets.keyboard.press('Control+z')
    await expectSettledA1('one centered -')
    await sheets.getByRole('button', { name: 'Borders', exact: true }).focus()
    await sheets.keyboard.press('Control+z')
    await expectSettledA1('one - -')

    // In the grid Univer takes the key, and the app must not undo a second step.
    await center.click()
    await expectA1('one centered -')
    await clickA(3)
    await sheets.keyboard.press('Control+z')
    await expectSettledA1('one - -')
    await sheets.keyboard.press('Control+z')
    await expectSettledA1('- - -')
  } finally {
    await closeAndSaveVideo(launched, 'sheets-undo-from-ribbon')
  }
})
