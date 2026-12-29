import { test, expect, _electron as electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { keepEvaluateAnswers } from './helpers'

/** A picture is clicked, given a correction, a style and a shape from the ribbon, and saved. */

const EMU = 12700
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEklEQVR4nGNoWOGDFTEMLQkALm1T4SDNYkcAAAAASUVORK5CYII='
const PICTURE =
  '<p:pic><p:nvPicPr><p:cNvPr id="900" name="pic"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
  '<p:blipFill><a:blip r:embed="rIdPic"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  `<p:spPr><a:xfrm><a:off x="${300 * EMU}" y="${150 * EMU}"/><a:ext cx="${320 * EMU}" cy="${240 * EMU}"/></a:xfrm>` +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'

test('the Picture tab corrects, styles and crops the picture picked', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-picture-tools-'))
  try {
    const fixture = join(dir, 'fixture')
    await cp(resolve('e2e/assets/font-manager-rubik'), fixture, { recursive: true })
    const edit = async (file: string, change: (xml: string) => string) => {
      const path = join(fixture, file)
      await writeFile(path, change(await readFile(path, 'utf8')))
    }
    await edit('ppt/slides/slide1.xml', (xml) =>
      xml.replace('</p:spTree>', `${PICTURE}</p:spTree>`),
    )
    await edit('ppt/slides/_rels/slide1.xml.rels', (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/pic.png"/></Relationships>',
      ),
    )
    await edit('[Content_Types].xml', (xml) =>
      xml.includes('Extension="png"')
        ? xml
        : xml.replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>'),
    )
    await mkdir(join(fixture, 'ppt/media'), { recursive: true })
    await writeFile(join(fixture, 'ppt/media/pic.png'), Buffer.from(PNG, 'base64'))
    const pptx = join(dir, 'deck.pptx')
    execFileSync('zip', ['-X', '-q', '-r', pptx, '.'], { cwd: fixture })

    const require = createRequire(resolve('apps/slides/package.json'))
    const { ELECTRON_RUN_AS_NODE: _node, ...env } = process.env
    const app = await electron.launch({
      executablePath: require('electron'),
      args: [
        ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : []),
        resolve('apps/slides'),
        pptx,
      ],
      env: { ...env, GENOFFICE_USER_DATA: join(dir, 'user-data'), GENOFFICE_LANG: 'en' },
    })
    keepEvaluateAnswers(app)
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(8000)
      await expect(page.locator('.stage-wrap canvas').first()).toBeVisible()
      const box = (await page.locator('.stage-rel').boundingBox())!
      // the middle of the picture, on a slide of 960 by 540 pt
      await page.mouse.click(box.x + (box.width * 460) / 960, box.y + (box.height * 270) / 540)
      await page.locator('.ribbon-tab', { hasText: 'Picture' }).click()
      const ribbon = page.locator('.ribbon-body')
      const open = (label: string) => ribbon.getByRole('button', { name: label }).first().click()

      await open('Corrections')
      await page.locator('.rb-pic-cell[aria-label="Brightness: +20% Contrast: +20%"]').click()
      await expect(page.locator('.rb-pic-menu')).toHaveCount(0)

      await open('Quick Styles')
      await page.locator('.rb-pic-styles .rb-pic-cell').nth(6).click()
      await expect(page.locator('.rb-pic-menu')).toHaveCount(0)

      await open('Crop')
      const shapes = page.locator('.rb-sub-trigger', { hasText: 'Crop to Shape' })
      await shapes.click()
      await expect(page.locator('.rb-submenu')).toBeVisible()
      // Escape leaves the shapes, and the menu they came from stays
      await page.keyboard.press('Escape')
      await expect(page.locator('.rb-submenu')).toHaveCount(0)
      await shapes.click()
      await page.locator('.rb-submenu [data-prst="ellipse"]').click()

      // Save is a command of the shell's menu; on its own the editor is asked directly
      type Saves = { slidesApi: { save: () => Promise<unknown> } }
      await expect(page.locator('.rb-submenu')).toHaveCount(0)
      await page.evaluate(() => (window as unknown as Saves).slidesApi.save())
      const saved = () =>
        execFileSync('unzip', ['-p', pptx, 'ppt/slides/slide1.xml'], { encoding: 'utf8' })
      await expect.poll(saved).toContain('prst="ellipse"')
      const xml = saved()
      expect(xml).toMatch(/<a:lum bright="20000" contrast="20000"\/>/)
      expect(xml).toMatch(/<a:ln w="228600"[^>]*cmpd="thickThin"/)
    } finally {
      // a deck left unsaved by a step that failed would ask about it, and wait
      await app
        .evaluate(({ dialog }) => {
          dialog.showMessageBox = (async () => ({
            response: 1,
            checkboxChecked: false,
          })) as typeof dialog.showMessageBox
        })
        .catch(() => {})
      await app.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
