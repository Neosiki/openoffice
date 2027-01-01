import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

interface PanelApi {
  aiOfficeFilePanel: {
    quickLookOpen(path: string, nav: object): Promise<boolean>
    quickLookClose(): void
  }
}

test('a preview shown once does not keep the app running after its last window', async () => {
  // macOS keeps running without a window by design
  test.skip(process.platform === 'darwin')
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-ql-')), 'note.md')
  await writeFile(file, '# Note\n')
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'quick-look-leaves',
    openFile: file,
  })
  const { app } = launched
  const child = app.process()
  const shown = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))
  try {
    const page = await waitForPageWithUrl(app, 'renderer/index.html')
    await page.waitForFunction(() => 'aiOfficeFilePanel' in window)
    await expect
      .poll(() =>
        page.evaluate(
          (path) =>
            (window as unknown as PanelApi).aiOfficeFilePanel.quickLookOpen(path, {
              canPrev: false,
              canNext: false,
              direction: 'none',
            }),
          file,
        ),
      )
      .toBe(true)
    await expect.poll(shown).toEqual([true, true])
    await page.evaluate(() => (window as unknown as PanelApi).aiOfficeFilePanel.quickLookClose())
    await expect.poll(async () => (await shown()).filter(Boolean).length).toBe(1)

    // the person closes the only window they can see
    await app
      .evaluate(({ BrowserWindow }) => {
        for (const win of BrowserWindow.getAllWindows()) if (win.isVisible()) win.close()
      })
      .catch(() => undefined)
    await expect.poll(() => child.exitCode, { timeout: 15_000 }).toBe(0)
  } finally {
    if (child.exitCode === null) await closeAndSaveVideo(launched, 'quick-look-leaves')
  }
})
