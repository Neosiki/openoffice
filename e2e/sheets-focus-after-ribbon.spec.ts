import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl, type LaunchedApp } from './helpers'

interface Range {
  activate(): unknown
  setValues(values: unknown[][]): unknown
  getA1Notation(): string
  getCellData(): { v?: unknown; f?: string } | null
  getCellStyleData(): { ht?: number | null; fs?: number; bg?: object | null } | null
}
interface Facade {
  getActiveWorkbook(): {
    getActiveRange(): Range | null
    getActiveSheet(): { getRange(a1: string): Range }
  } | null
}

async function openBlank(name: string): Promise<{ launched: LaunchedApp; sheets: Page }> {
  const scratch = await mkdtemp(join(tmpdir(), 'genoffice-ribbon-focus-'))
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: name,
    env: { GENOFFICE_DEBUG_HOOKS: '1' },
  })
  await launched.app.evaluate(({ app }, dir) => {
    app.setPath('documents', dir)
  }, scratch)
  await launched.page.locator('.quick-card').nth(1).click()
  const sheets = await waitForPageWithUrl(launched.app, '://sheets/')
  await sheets.waitForFunction(
    () =>
      (
        window as unknown as { __genofficeDebug?: { univerAPI?: Facade } }
      ).__genofficeDebug?.univerAPI?.getActiveWorkbook() != null,
    null,
    { timeout: 30_000 },
  )
  await sheets.waitForTimeout(1_500)
  return { launched, sheets }
}

const facade = (sheets: Page) => {
  const read = (a1: string) =>
    sheets.evaluate((a1) => {
      const api = (window as unknown as { __genofficeDebug: { univerAPI: Facade } })
        .__genofficeDebug.univerAPI
      const range = api.getActiveWorkbook()!.getActiveSheet().getRange(a1)
      const style = range.getCellStyleData()
      return {
        text: range.getCellData()?.v ?? null,
        align: style?.ht ?? null,
        size: style?.fs ?? null,
        filled: Boolean(style?.bg),
      }
    }, a1)
  return {
    expectCell: (a1: string, state: object) =>
      expect.poll(() => read(a1), { timeout: 5_000 }).toMatchObject(state),
    expectSelected: (a1: string) =>
      expect
        .poll(
          () =>
            sheets.evaluate(() =>
              (
                window as unknown as { __genofficeDebug: { univerAPI: Facade } }
              ).__genofficeDebug.univerAPI
                .getActiveWorkbook()!
                .getActiveRange()
                ?.getA1Notation(),
            ),
          { timeout: 5_000 },
        )
        .toBe(a1),
    fillAndSelect: (a1: string, values: unknown[][]) =>
      sheets.evaluate(
        ({ a1, values }) => {
          const api = (window as unknown as { __genofficeDebug: { univerAPI: Facade } })
            .__genofficeDebug.univerAPI
          const range = api.getActiveWorkbook()!.getActiveSheet().getRange(a1)
          range.setValues(values)
          range.activate()
        },
        { a1, values },
      ),
  }
}

async function clickA1(sheets: Page): Promise<void> {
  const grid = await sheets.evaluate(() => {
    for (const canvas of document.querySelectorAll('canvas')) {
      const rect = canvas.getBoundingClientRect()
      if (rect.width > 500 && rect.height > 300) return { x: rect.x, y: rect.y }
    }
    return null
  })
  if (!grid) throw new Error('worksheet canvas not found')
  // 46px row header, 24px column header
  await sheets.mouse.click(grid.x + 46 + 43, grid.y + 24 + 10)
}

test('sheets: the arrow keys and typing go on in the grid after the ribbon', async () => {
  const { launched, sheets } = await openBlank('sheets-focus-after-ribbon')
  try {
    const { expectCell, expectSelected } = facade(sheets)
    const key = (name: string): Promise<void> => sheets.keyboard.press(name)
    const center = sheets.getByRole('button', { name: 'Align center' })
    await clickA1(sheets)

    await center.click()
    await key('ArrowDown')
    await expectSelected('A2')
    await sheets.keyboard.type('two', { delay: 30 })
    await key('Enter')
    await expectCell('A1', { text: null, align: 2 })
    await expectCell('A2', { text: 'two', align: null })
    await expectSelected('A3')

    // a menu keeps the keyboard until something is picked, or Escape
    const borders = sheets.getByRole('button', { name: 'Borders', exact: true })
    await borders.click()
    await expect(borders).toBeFocused()
    await sheets.getByRole('option', { name: 'All borders' }).click()
    await key('ArrowDown')
    await expectSelected('A4')
    await borders.click()
    await key('Escape')
    await key('ArrowDown')
    await expectSelected('A5')

    // a value typed in the ribbon
    await sheets.locator('input[aria-label="Font size"]').click()
    await sheets.keyboard.type('20')
    await key('Enter')
    await expectCell('A5', { size: 20 })
    await key('ArrowUp')
    await expectSelected('A4')

    // walking the ribbon with the keyboard is left alone
    await center.focus()
    await key('Enter')
    await expectCell('A4', { align: 2 })
    await expect(center).toBeFocused()
    await key('Escape')
    await key('ArrowUp')
    await expectSelected('A3')
  } finally {
    await closeAndSaveVideo(launched, 'sheets-focus-after-ribbon')
  }
})

test('sheets: a ribbon button pressed while typing keeps what was typed', async () => {
  const { launched, sheets } = await openBlank('sheets-ribbon-while-typing')
  try {
    const { expectCell, expectSelected } = facade(sheets)
    const type = (text: string): Promise<void> => sheets.keyboard.type(text, { delay: 30 })
    await clickA1(sheets)

    // The command runs on the cell typed in, not on the one below it.
    await type('one')
    await sheets.getByRole('button', { name: 'Align center' }).click()
    await expectCell('A1', { text: 'one', align: 2 })
    await expectCell('A2', { text: null, align: null })
    await expectSelected('A1')
    await sheets.keyboard.press('Control+z')
    await expectCell('A1', { text: 'one', align: null })
    await sheets.keyboard.press('Control+z')
    await expectCell('A1', { text: null })

    await sheets.keyboard.press('ArrowDown')
    await type('=1+2')
    await sheets.getByRole('button', { name: 'Fill color', exact: true }).click()
    await expectCell('A2', { text: 3, filled: true })

    // The row typed in goes, and comes back with the text.
    await sheets.keyboard.press('ArrowDown')
    await type('gone')
    await sheets.locator('button[data-tip="Delete row"]').first().click()
    await expectCell('A3', { text: null })
    await sheets.keyboard.press('Control+z')
    await expectCell('A3', { text: 'gone' })
    await expectCell('A2', { text: 3 })
  } finally {
    await closeAndSaveVideo(launched, 'sheets-ribbon-while-typing')
  }
})

test('sheets: Delete and Ctrl+Z after a chart button mean the chart', async () => {
  const { launched, sheets } = await openBlank('sheets-chart-ribbon-focus')
  try {
    const { expectCell, expectSelected, fillAndSelect } = facade(sheets)
    const chart = sheets.locator('.shape-editable')
    const active = (type: string) =>
      sheets.locator(`.excel-header .ribbon-tool.active[data-tip="${type}"]`)
    await fillAndSelect('A1:A3', [[1], [2], [3]])
    await sheets.locator('.ribbon-tabs button', { hasText: 'Insert' }).click()
    await sheets.locator('.excel-header button[data-tip^="Column chart"]').click()
    await expect(chart).toHaveCount(1)
    await sheets.waitForTimeout(1_000)
    const box = (await chart.boundingBox())!
    await sheets.mouse.click(box.x + box.width / 2, box.y + 14)
    await sheets.locator('.ribbon-tabs button.contextual').click()

    // The chart is drawn anew for its type.
    await sheets.locator('.excel-header button[data-tip="Bar"]').click()
    await expect(active('Bar')).toBeVisible()
    await expect(chart).toBeFocused()
    await sheets.keyboard.press('Control+z')
    await expect(active('Column')).toBeVisible()
    await sheets.keyboard.press('Control+y')
    await expect(active('Bar')).toBeVisible()

    await expect(chart).toBeFocused()
    await sheets.keyboard.press('Delete')
    await expect(chart).toHaveCount(0)
    await expectCell('A1', { text: 1 })
    await sheets.keyboard.press('Control+z')
    await expect(chart).toHaveCount(1)
    await sheets.keyboard.press('ArrowDown')
    await expectSelected('A2')
  } finally {
    await closeAndSaveVideo(launched, 'sheets-chart-ribbon-focus')
  }
})
