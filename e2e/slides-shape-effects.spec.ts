import { test, expect, _electron as electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { keepEvaluateAnswers } from './helpers'

/**
 * Reflections and the soft edges of shapes are made from what a hidden group draws. That
 * needs a real canvas, and when it fails nothing but the effect is missing: no unit test
 * and no error would tell.
 */

const EMU = 12700
const shape = (id: number, x: number, prst: string, effect: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="fx${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
  `<a:xfrm><a:off x="${x * EMU}" y="${100 * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/></a:xfrm>` +
  `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>` +
  `<a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:ln><a:noFill/></a:ln>` +
  `<a:effectLst>${effect}</a:effectLst></p:spPr></p:sp>`

test('a reflection and the soft edges of an ellipse are on the slide', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-shape-effects-'))
  try {
    const fixture = join(dir, 'fixture')
    await cp(resolve('e2e/assets/font-manager-rubik'), fixture, { recursive: true })
    const xmlPath = join(fixture, 'ppt/slides/slide1.xml')
    const xml = await readFile(xmlPath, 'utf8')
    const shapes =
      shape(
        901,
        50,
        'rect',
        '<a:reflection blurRad="6350" stA="80000" endA="300" endPos="90000" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/>',
      ) + shape(902, 350, 'ellipse', `<a:softEdge rad="${20 * EMU}"/>`)
    await writeFile(
      xmlPath,
      xml.replace(
        /(<p:spTree>.*?<\/p:grpSpPr>|<p:spTree>.*?<p:grpSpPr\/>).*<\/p:spTree>/s,
        `$1${shapes}</p:spTree>`,
      ),
    )
    const width = Number(
      /<p:sldSz[^>]*cx="(\d+)"/.exec(
        await readFile(join(fixture, 'ppt/presentation.xml'), 'utf8'),
      )![1],
    )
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
      await expect(page.locator('.slide-list canvas').first()).toBeVisible()
      /** How dark the thumbnail is at a point of the slide (pt), 0 to 1 */
      const ink = (x: number, y: number) =>
        page.evaluate(
          ([x, y, width]) => {
            const c = document.querySelector<HTMLCanvasElement>('.slide-list canvas')!
            const k = c.width / width!
            const [r] = c.getContext('2d')!.getImageData(x! * k, y! * k, 1, 1).data
            return 1 - r! / 255
          },
          [x, y, width / EMU],
        )
      await expect.poll(() => ink(150, 150)).toBeGreaterThan(0.95)
      // right under the rectangle, and further down where it has faded
      await expect.poll(() => ink(150, 210)).toBeGreaterThan(0.5)
      expect(await ink(150, 270)).toBeLessThan(0.35)
      // the ellipse: black in the middle, gone 8 pt inside its left end
      expect(await ink(450, 150)).toBeGreaterThan(0.95)
      expect(await ink(358, 150)).toBeLessThan(0.1)
    } finally {
      await app.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
