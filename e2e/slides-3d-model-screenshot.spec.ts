import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBlankPptx, openPptx, patchSlideXml } from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

/** A button of the Insert tab's Images group, which a narrow window folds into one */
async function insert(page: Page, name: RegExp) {
  await page.getByText('Insert', { exact: true }).first().click()
  const button = page.getByRole('button', { name })
  const folded = page.locator('[data-rbgroup="images"] [data-rb-fold]')
  await expect(button.or(folded).first()).toBeVisible()
  if (await folded.count()) await folded.click()
  await button.click()
}

/** A tetrahedron 2 wide, 3 tall and 4 deep */
const OBJ = 'v 0 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 4\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n'

test('slides: a 3D model turned, viewed, panned and zoomed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-3d-'))
  const [file, model] = [join(dir, 'model.pptx'), join(dir, 'tetra.obj')]
  await writeFile(file, await createBlankPptx())
  await writeFile(model, OBJ)
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-3d-model',
    openFile: file,
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    const drawable = await page.evaluate(
      () => !!document.createElement('canvas').getContext('webgl2'),
    )
    test.skip(!drawable, 'this machine draws no WebGL')
    const saved = async () => {
      await page
        .locator('.qa-btn')
        .first()
        .click({ timeout: 1000 })
        .catch(() => {})
      return patchSlideXml((await openPptx(await readFile(file))).deck.slides[0]!)
    }

    await launched.app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [path],
      })) as typeof dialog.showOpenDialog
    }, model)
    await insert(page, /^3D Models$/)
    const handle = page.getByTestId('model3d-turn')
    await expect(handle).toBeVisible({ timeout: 20_000 })
    await expect.poll(saved).toContain('<am3d:rot ax="0" ay="0" az="0"/>')
    // four ninths of a 16:9 slide, as PowerPoint inserts one
    expect(await saved()).toContain('<am3d:objViewport viewportSz="5418667"/>')

    await page.locator('[data-model3d-view="ribbonModel3dLeft"]').click()
    await expect.poll(saved).toContain('<am3d:rot ax="0" ay="5400000" az="0"/>')

    // half a degree a pixel: 60 to the right goes on for 30 degrees
    const at = (await handle.boundingBox())!
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForSelector('.m3d-live canvas')
    await page.mouse.move(x + 60, y, { steps: 5 })
    await page.mouse.up()
    await expect.poll(saved).toContain('<am3d:rot ax="0" ay="7200000" az="0"/>')
    await expect(page.locator('.m3d-live canvas')).toHaveCount(0)
    await page.keyboard.press('Control+z')
    await expect.poll(saved).toContain('<am3d:rot ax="0" ay="5400000" az="0"/>')

    await page.locator('[data-model3d="pan-zoom"]').click()
    await page.getByTestId('model3d-pan').press('ArrowRight')
    await expect.poll(saved).toContain('<am3d:winViewport/>')
    expect(await saved()).toMatch(/<am3d:pos x="-?[1-9]\d*" y="0"/)
    await page.keyboard.press('Escape')
    await expect(handle).toBeVisible()

    await page.locator('[data-model3d="reset-size"]').click()
    await expect.poll(saved).toContain('<am3d:objViewport viewportSz="5418667"/>')
    expect(await saved()).toContain('<am3d:rot ax="0" ay="0" az="0"/>')
  } finally {
    await closeAndSaveVideo(launched, 'slides-3d-model')
  }
})

test('slides: a window and a part of the screen as pictures', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-shot-')), 'shot.pptx')
  await writeFile(file, await createBlankPptx())
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-screenshot',
    openFile: file,
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    // never the real screen of the machine this runs on
    await launched.app.evaluate(({ desktopCapturer, nativeImage }) => {
      const plain = (width: number, height: number) =>
        nativeImage.createFromBitmap(Buffer.alloc(width * height * 4, 0x80), { width, height })
      desktopCapturer.getSources = (async (o: { types: string[] }) =>
        [
          { id: 'screen:0:0', name: 'A screen', thumbnail: plain(1600, 900) },
          { id: 'window:1:0', name: 'A window', thumbnail: plain(640, 480) },
        ].filter((s) =>
          o.types.includes(s.id.split(':')[0]!),
        )) as unknown as typeof desktopCapturer.getSources
    })
    const pictures = async () => {
      await page
        .locator('.qa-btn')
        .first()
        .click({ timeout: 1000 })
        .catch(() => {})
      const { slides } = (await openPptx(await readFile(file))).deck
      return slides[0]!.elements
        .filter((e) => e.type === 'picture')
        .map((e) => Math.round((e.transform.offset.cx / e.transform.offset.cy) * 100) / 100)
    }
    const dialog = () => insert(page, /^Screenshot$/)

    await dialog()
    await page.getByRole('button', { name: 'A window' }).click()
    await expect(page.locator('.screenshot-dlg')).toHaveCount(0, { timeout: 15_000 })
    await expect.poll(pictures).toEqual([1.33])

    await dialog()
    await page.getByRole('button', { name: 'A screen' }).click()
    const clip = (await page.locator('.screenshot-clip img').boundingBox())!
    await page.mouse.move(clip.x + clip.width * 0.25, clip.y + clip.height * 0.25)
    await page.mouse.down()
    await page.mouse.move(clip.x + clip.width * 0.75, clip.y + clip.height * 0.5, { steps: 5 })
    await page.mouse.up()
    await expect(page.getByTestId('screenshot-clip-rect')).toBeVisible()
    await page.locator('.screenshot-dlg button.primary').click()
    await expect.poll(pictures).toEqual([1.33, 3.56])
  } finally {
    await closeAndSaveVideo(launched, 'slides-screenshot')
  }
})
