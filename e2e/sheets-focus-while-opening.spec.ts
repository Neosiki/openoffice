import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { csvToXlsxBufferForOpen } from '../packages/xlsx-gateway/src/gateway/csv-import'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

interface Facade {
  getActiveWorkbook(): {
    getActiveSheet(): { getRange(a1: string): { getCellData(): { v?: unknown } | null } }
  } | null
}
type Hooked = {
  __genofficeDebug?: { univerAPI?: Facade }
  /** what had the focus after the field: empty while the field keeps it */
  __lostTo?: string[]
}

/**
 * Univer selects a first cell a moment after an opened workbook can be used, and moved the focus
 * into the cell editor with it: what was typed by then into a dialog went on in the cell. The
 * moment is short, so the page itself looks for it, from its first script on.
 */
test('sheets: a field that is used while a workbook gets ready keeps the keyboard', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-focus-opening-'))
  const file = join(dir, 'scores.xlsx')
  await writeFile(file, (await csvToXlsxBufferForOpen('Name,Score\nAda,10', 'Sheet1')).buffer)
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'sheets-focus-while-opening',
    env: { GENOFFICE_DEBUG_HOOKS: '1' },
  })
  try {
    await launched.app.context().addInitScript(() => {
      const looking = setInterval(() => {
        const field = document.querySelector<HTMLElement>('input[aria-label="Font size"]')
        field?.focus()
        if (!field || document.activeElement !== field) return
        clearInterval(looking)
        const lostTo: string[] = ((window as unknown as Hooked).__lostTo = [])
        field.addEventListener('blur', () =>
          setTimeout(() => lostTo.push(document.activeElement?.id || 'nothing')),
        )
      }, 1)
    })
    await launched.page.evaluate(
      (path) =>
        (
          window as unknown as { aiOffice: { openPath(path: string): Promise<void> } }
        ).aiOffice.openPath(path),
      file,
    )
    const sheets = await waitForPageWithUrl(launched.app, '://sheets/')
    const cell = (a1: string) =>
      sheets.evaluate(
        (a1) =>
          (window as unknown as Hooked).__genofficeDebug?.univerAPI
            ?.getActiveWorkbook()
            ?.getActiveSheet()
            .getRange(a1)
            .getCellData()?.v,
        a1,
      )
    const lostTo = () => sheets.evaluate(() => (window as unknown as Hooked).__lostTo)
    await expect.poll(() => cell('B2'), { timeout: 30_000 }).toBe(10)
    await expect.poll(lostTo).toBeDefined()
    await sheets.waitForTimeout(1_000)
    expect(await lostTo()).toEqual([])

    // and the grid takes it with the first click
    const canvas = await sheets.evaluate(() => {
      const boxes = [...document.querySelectorAll('canvas')].map((each) =>
        each.getBoundingClientRect(),
      )
      const grid = boxes.find(({ width, height }) => width > 500 && height > 300)
      return grid ? { x: grid.x, y: grid.y } : null
    })
    // 46px row header, 24px column header
    await sheets.mouse.click(canvas!.x + 46 + 43, canvas!.y + 24 + 10)
    await sheets.keyboard.type('Who', { delay: 30 })
    await sheets.keyboard.press('Enter')
    await expect.poll(() => cell('A1')).toBe('Who')
  } finally {
    await closeAndSaveVideo(launched, 'sheets-focus-while-opening')
  }
})
