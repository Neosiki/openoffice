/**
 * The image editor in the built shell: opening from the folder, the edit tools, drawing on the
 * picture, and what ends up in the saved file.
 */
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import {
  closeAndSaveVideo,
  hardKill,
  launchShell,
  screenshotPath,
  waitForPageWithUrl,
} from './helpers'

interface ShellApis {
  aiOffice: { openPath(path: string): Promise<void>; setTheme(theme: string): Promise<void> }
  aiOfficeTabs: {
    list(): Promise<{ id: string; kind: string; title: string; filePath?: string }[]>
    activate(id: string): Promise<void>
  }
}

const THUMBNAIL = '\xff\xd8\xff\xe0thumbnail of the face\xff\xd9'

/** A JPEG as a phone writes it: lying on its side, with a thumbnail of the untouched photo. */
function asPhonePhoto(jpeg: Buffer): Buffer {
  const u16 = (v: number) => [v & 255, v >> 8]
  const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)]
  const entry = (tag: number, type: number, value: number) => [
    ...u16(tag),
    ...u16(type),
    ...u32(1),
    ...u32(value),
  ]
  const tiff = [
    ...Buffer.from('II*\0'),
    ...u32(8),
    ...u16(1),
    ...entry(0x112, 3, 6),
    ...u32(26),
    ...u16(2),
    ...entry(0x201, 4, 56),
    ...entry(0x202, 4, THUMBNAIL.length),
    ...u32(0),
    ...Buffer.from(THUMBNAIL, 'latin1'),
  ]
  const body = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from(tiff)])
  const size = body.length + 2
  return Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff, 0xe1, size >> 8, size & 255]),
    body,
    jpeg.subarray(2),
  ])
}

/** A plain scene drawn by the page: sky, sun, hill, and a red square to find again. */
async function drawnPicture(
  page: Page,
  type: 'image/jpeg' | 'image/png',
  width: number,
  height: number,
): Promise<Buffer> {
  const base64 = await page.evaluate(
    ([mime, w, h]) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')!
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#9ecbe8'
        ctx.fillRect(0, 0, w, h)
      }
      ctx.fillStyle = '#f5c542'
      ctx.beginPath()
      ctx.arc(w * 0.75, h * 0.25, h * 0.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#5b8c4a'
      ctx.beginPath()
      ctx.ellipse(w * 0.4, h * 1.1, w * 0.7, h * 0.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#d02020'
      ctx.fillRect(0, 0, w / 10, h / 10)
      return canvas.toDataURL(mime, 0.95).split(',')[1]
    },
    [type, width, height] as const,
  )
  return Buffer.from(base64, 'base64')
}

async function decoded(
  page: Page,
  file: string,
  at: [number, number][] = [],
): Promise<{ width: number; height: number; pixels: number[][] }> {
  const base64 = (await readFile(file)).toString('base64')
  return page.evaluate(
    async ([data, points]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes]))
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      return {
        width: bitmap.width,
        height: bitmap.height,
        pixels: points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]),
      }
    },
    [base64, at] as const,
  )
}

/** Answers the native dialogs: where to save, and which button to press. */
async function answerDialogs(
  app: ElectronApplication,
  answers: { savePath?: string; button?: number },
): Promise<void> {
  await app.evaluate(({ dialog }, { savePath, button }) => {
    const log = ((globalThis as unknown as { asked?: string[] }).asked ??= [])
    dialog.showSaveDialog = (async () =>
      savePath
        ? { canceled: false, filePath: savePath }
        : { canceled: true, filePath: '' }) as typeof dialog.showSaveDialog
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args.at(-1) as { message: string }
      log.push(options.message)
      return { response: button ?? 0, checkboxChecked: false }
    }) as typeof dialog.showMessageBox
  }, answers)
}

const asked = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { asked?: string[] }).asked ?? [])

const tool = (page: Page, name: string) => page.locator(`.im-tools [data-action="${name}"]`)
const size = (page: Page) => page.locator('.im-size')
const status = (page: Page) => page.locator('.im-save-status')

/** Screen point of a place given as a share of the shown picture. */
async function onPicture(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator('.im-paper').boundingBox())!
  return { x: box.x + box.width * x, y: box.y + box.height * y }
}

async function dragOnPicture(
  page: Page,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  const [a, b] = [await onPicture(page, ...from), await onPicture(page, ...to)]
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2)
  await page.mouse.move(b.x, b.y)
  await page.mouse.up()
}

const shot = async (page: Page, name: string) => {
  if (process.env.IMAGE_SHOTS) await page.screenshot({ path: join(process.env.IMAGE_SHOTS, name) })
  else await page.screenshot({ path: screenshotPath(`image-${name.replace('.png', '')}`) })
}

async function withPictures(
  run: (tools: { app: ElectronApplication; shell: Page; dir: string }) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-image-'))
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'image-editor',
    recordVideo: false,
    lang: process.env.IMAGE_LANG ?? 'en',
    settings: { defaultSaveDir: dir },
  })
  try {
    await run({ app: launched.app, shell: launched.page, dir })
  } finally {
    await closeAndSaveVideo(launched, 'image-editor')
    rmSync(dir, { recursive: true, force: true })
  }
}

async function open(app: ElectronApplication, shell: Page, path: string): Promise<Page> {
  await shell.evaluate((p) => (window as unknown as ShellApis).aiOffice.openPath(p), path)
  const page = await waitForPageWithUrl(app, '://image/')
  await expect(size(page)).toBeVisible({ timeout: 20_000 })
  return page
}

test.describe('Image editor', () => {
  test('edits a phone photo and saves it without the covered face', async () => {
    test.setTimeout(120_000)
    await withPictures(async ({ app, shell, dir }) => {
      const photo = join(dir, 'a photo.jpg')
      await writeFile(photo, asPhonePhoto(await drawnPicture(shell, 'image/jpeg', 2400, 1600)))
      const before = await readFile(photo)
      const page = await open(app, shell, photo)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(String(e)))

      // stands upright, unchanged, and saving it writes nothing
      await expect(size(page)).toHaveText('1600 × 2400')
      await expect(status(page)).toHaveText(/Saved|저장됨/)
      await shot(page, '1-open.png')
      await page.locator('.im-quick [data-action="save"]').click()
      await page.waitForTimeout(300)
      expect((await readFile(photo)).equals(before)).toBe(true)

      // turn, undo, turn again
      await tool(page, 'turn').click()
      await page.locator('[data-action="turnLeft"]').click()
      await expect(size(page)).toHaveText('2400 × 1600')
      await page.keyboard.press('Control+z')
      await expect(size(page)).toHaveText('1600 × 2400')
      await page.locator('[data-action="turnLeft"]').click()
      await expect(size(page)).toHaveText('2400 × 1600')
      await expect(status(page)).toHaveText(/Unsaved|저장하지 않은/)

      // crop by a corner
      await tool(page, 'crop').click()
      const corner = page.locator('[data-handle="se"]')
      const grip = (await corner.boundingBox())!
      await page.mouse.move(grip.x + 5, grip.y + 5)
      await page.mouse.down()
      const half = await onPicture(page, 0.5, 0.5)
      await page.mouse.move(half.x, half.y, { steps: 4 })
      await page.mouse.up()
      await shot(page, '2-crop.png')
      await page.keyboard.press('Enter')
      await expect(size(page)).toHaveText(/^1(19|20)\d × (79|80)\d$/)

      // a slider shows its effect at once; going on to the next tool keeps it
      await tool(page, 'adjust').click()
      const brightness = page.locator('.im-panel input[type="range"]').first()
      await brightness.focus()
      for (let i = 0; i < 5; i++) await page.keyboard.press('PageUp')
      await shot(page, '3-adjust.png')

      await tool(page, 'mosaic').click()
      await dragOnPicture(page, [0, 0], [0.3, 0.3])
      await expect(page.locator('.im-tools [data-action="text"]')).toBeEnabled()

      // words, an arrow, and moving the words
      await tool(page, 'text').click()
      const spot = await onPicture(page, 0.45, 0.4)
      await page.mouse.click(spot.x, spot.y)
      await page.locator('.im-typing').fill('안녕하세요\nhello')
      await shot(page, '4-typing.png')
      await page.keyboard.press('Escape')
      await expect(page.locator('.im-selected')).toBeVisible()
      await tool(page, 'arrow').click()
      await dragOnPicture(page, [0.2, 0.9], [0.5, 0.65])
      await expect(page.locator('[data-end]')).toHaveCount(2)
      await shot(page, '5-notes.png')
      await tool(page, 'arrow').click()
      const words = await onPicture(page, 0.5, 0.45)
      await page.mouse.click(words.x, words.y)
      const placed = (await page.locator('.im-selected').boundingBox())!
      await page.mouse.move(words.x, words.y)
      await page.mouse.down()
      await page.mouse.move(words.x + 60, words.y + 20, { steps: 3 })
      await page.mouse.up()
      // opened again at once, while the move is still being written into the picture
      await page.mouse.dblclick(words.x + 60, words.y + 20)
      await expect(page.locator('.im-typing')).toHaveValue('안녕하세요\nhello')
      await page.waitForTimeout(600)
      await page.locator('.im-typing').press('Escape')
      await expect
        .poll(async () => Math.round((await page.locator('.im-selected').boundingBox())!.x))
        .toBe(Math.round(placed.x + 60))

      // saving in place: same format, upright, and no thumbnail of what the mosaic covers
      await page.keyboard.press('Control+z')
      await page.keyboard.press('Control+y')
      await page.locator('.im-quick [data-action="save"]').click()
      await expect(status(page)).toHaveText(/^(Saved|저장됨)$/, { timeout: 20_000 })
      const saved = await readFile(photo)
      expect(saved.equals(before)).toBe(false)
      expect(before.includes('thumbnail of the face')).toBe(true)
      expect(saved.includes('thumbnail of the face')).toBe(false)
      expect(saved.includes('Exif')).toBe(true)
      const shown = (await size(page).textContent())!.split(' × ').map(Number)
      const result = await decoded(page, photo)
      expect([result.width, result.height]).toEqual(shown)
      expect(errors).toEqual([])
    })
  })

  test('walks the folder, asks before losing an edit, and keeps transparency', async () => {
    test.setTimeout(120_000)
    await withPictures(async ({ app, shell, dir }) => {
      const names = ['2.png', '10.png', '1.png']
      for (const name of names) {
        await writeFile(join(dir, name), await drawnPicture(shell, 'image/png', 640, 400))
      }
      await writeFile(join(dir, 'notes.txt'), 'not a picture')
      const page = await open(app, shell, join(dir, '2.png'))
      const title = async () =>
        (await shell.evaluate(() => (window as unknown as ShellApis).aiOfficeTabs.list())).find(
          (t) => t.kind === 'image',
        )?.title

      // in the order a person reads the numbers
      await expect(page.locator('.im-count')).toHaveText('2 / 3')
      await page.locator('[data-action="next"]').click()
      await expect(page.locator('.im-count')).toHaveText('3 / 3')
      expect(await title()).toBe('10.png')
      await expect(page.locator('[data-action="next"]')).toBeDisabled()

      // an edit is asked about, and cancelling stays
      await tool(page, 'adjust').click()
      await page.getByRole('button', { name: /^(Invert|색 반전)$/ }).click()
      await expect(status(page)).toHaveText(/Unsaved|저장하지 않은/)
      await answerDialogs(app, { button: 2 })
      await page.locator('[data-action="previous"]').click()
      await expect.poll(async () => (await asked(app)).length).toBe(1)
      expect(await title()).toBe('10.png')

      // a transparent picture saved as JPEG: asked first, then white
      const copy = join(dir, 'copy.jpg')
      await answerDialogs(app, { button: 0, savePath: copy })
      await page.locator('.im-quick .im-text-btn').click()
      await expect(page.locator('.im-dialog')).toBeVisible()
      await shot(page, '6-save-as.png')
      await page.locator('.im-dialog .gs-dd-btn, .im-dialog button').first().click()
      await page.getByText(/^JPEG/).last().click()
      await page.locator('.im-dialog .im-btn.primary').click()
      await expect.poll(() => existsSync(copy), { timeout: 20_000 }).toBe(true)
      expect(await asked(app)).toHaveLength(2)
      expect((await decoded(page, copy, [[320, 30]])).pixels[0].slice(0, 3)).toEqual([
        255, 255, 255,
      ])
      await expect.poll(title).toBe('copy.jpg')

      // PNG keeps it
      await page.keyboard.press('Control+z')
      const png = join(dir, 'clear.png')
      await answerDialogs(app, { button: 0, savePath: png })
      await page.locator('.im-quick .im-text-btn').click()
      await page.locator('.im-dialog .gs-dd-btn, .im-dialog button').first().click()
      await page.getByText(/^PNG/).last().click()
      await page.locator('.im-dialog .im-btn.primary').click()
      await expect.poll(() => existsSync(png), { timeout: 20_000 }).toBe(true)
      expect((await decoded(page, png, [[320, 30]])).pixels[0][3]).toBe(0)
    })
  })

  test('watches a moving picture without touching it, and refuses what is no picture', async () => {
    test.setTimeout(120_000)
    await withPictures(async ({ app, shell, dir }) => {
      const fake = join(dir, 'fake.png')
      await writeFile(fake, 'plain text')
      await answerDialogs(app, { button: 0 })
      await shell.evaluate((p) => (window as unknown as ShellApis).aiOffice.openPath(p), fake)
      await expect.poll(async () => (await asked(app)).length).toBe(1)

      const gif = join(dir, 'moving.gif')
      // two frames of one black and one white pixel
      const frame = '21f90400140000002c0000000001000100000202'
      await writeFile(
        gif,
        Buffer.from(
          `47494638396101000100800000000000ffffff${frame}440100${frame}4c01003b`.replace(/\s/g, ''),
          'hex',
        ),
      )
      const before = (await stat(gif)).mtimeMs
      const page = await open(app, shell, gif)
      await expect(page.locator('img.im-moving')).toBeVisible()
      await expect(tool(page, 'crop')).toBeDisabled()
      await shot(page, '7-moving.png')
      await page.locator('.im-notice .im-btn').first().click()
      await expect(tool(page, 'crop')).toBeEnabled()
      await page.locator('.im-quick [data-action="save"]').click()
      await expect(page.locator('.im-dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('.im-dialog')).toHaveCount(0)
      expect((await stat(gif)).mtimeMs).toBe(before)

      await shell.evaluate(() => (window as unknown as ShellApis).aiOffice.setTheme('dark'))
      await page.waitForTimeout(300)
      await shot(page, '8-dark.png')
    })
  })

  test('prints the picture on one sheet, edits included', async () => {
    test.setTimeout(120_000)
    await withPictures(async ({ app, shell, dir }) => {
      const photo = join(dir, 'photo.jpg')
      await writeFile(photo, await drawnPicture(shell, 'image/jpeg', 2400, 1600))
      const page = await open(app, shell, photo)
      await tool(page, 'turn').click()
      await page.locator('[data-action="turnRight"]').click()
      await expect(size(page)).toHaveText('1600 × 2400')

      // never to a printer: the dialog's own "Save as PDF"
      const pdf = join(dir, 'photo.pdf')
      await answerDialogs(app, { savePath: pdf })
      await page.locator('[data-quick-print="menu-toggle"]').click()
      await page.locator('[data-quick-print="save-pdf"]').click()
      const dialog = page.locator('.gs-pl-dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.locator('canvas, img').first()).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(500)
      await shot(page, '9-print.png')
      await dialog.locator('button.primary').click()
      await expect.poll(() => existsSync(pdf), { timeout: 30_000 }).toBe(true)
      await expect(dialog).toHaveCount(0)

      const made = (await PDFDocument.load(await readFile(pdf))).getPages()
      expect(made).toHaveLength(1)
      const { width, height } = made[0].getSize()
      expect([Math.round(width), Math.round(height)]).toEqual([595, 842])
    })
  })

  test('brings an unsaved edit back after the app was killed', async () => {
    test.setTimeout(120_000)
    const dir = await mkdtemp(join(tmpdir(), 'genoffice-image-'))
    const options = {
      onboardingSeen: true,
      videoDir: 'image-editor',
      recordVideo: false,
      settings: { defaultSaveDir: dir },
    }
    const first = await launchShell(options)
    const file = join(dir, 'a.png')
    await writeFile(file, await drawnPicture(first.page, 'image/png', 300, 200))
    const page = await open(first.app, first.page, file)
    await tool(page, 'turn').click()
    await page.locator('[data-action="turnRight"]').click()
    await expect(size(page)).toHaveText('200 × 300')
    const copies = join(first.userDataDir, 'image-autosave')
    await expect
      .poll(() => existsSync(copies) && readdirSync(copies).some((f) => f.endsWith('.png')), {
        timeout: 40_000,
      })
      .toBe(true)
    await hardKill(first)

    const second = await launchShell({ ...options, userDataDir: first.userDataDir })
    try {
      await second.page.locator('[role="dialog"] button').last().click()
      await expect
        .poll(() =>
          second.page.evaluate(async () => {
            const { list, activate } = (window as unknown as ShellApis).aiOfficeTabs
            const tab = (await list()).find((t) => t.kind === 'image')
            if (tab) await activate(tab.id)
            return tab?.title
          }),
        )
        .toBe('a.png')
      const again = await waitForPageWithUrl(second.app, '://image/')
      await expect(size(again)).toHaveText('200 × 300')
      await expect(status(again)).toHaveText(/Unsaved|저장하지 않은/)
    } finally {
      await closeAndSaveVideo(second, 'image-recovery')
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
