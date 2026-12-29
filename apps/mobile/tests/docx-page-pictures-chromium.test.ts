// @vitest-environment node
// Where pictures of whole pages stand in a real Chromium: at the corner of the paper in the page
// view, whatever the margins, and in the text as wide as the screen while editing.
// Skipped without Playwright's Chromium.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NEW_PAGE, PAPER, picture, pictureDocx, sectionEnd, words } from './helpers/docxPagePicture'
import { pageScript } from './helpers/pdfInChromium'

const ENTRY = `
import { openPages } from './src/renderer/editors/docx/pdf/pageSource'
import { mountDocxEditor } from './src/renderer/editors/docx/editor'
import { parseDocxForRead } from './src/renderer/editors/docx/read/parse'
const bytesOf = (file) => Uint8Array.from(atob(file), (char) => char.charCodeAt(0))
const place = (img, from) => {
  const [a, b] = [img.getBoundingClientRect(), from.getBoundingClientRect()]
  return [a.left - b.left, a.top - b.top, a.width, a.height].map(Math.round)
}
window.onPages = async (file) => {
  const parsed = await parseDocxForRead(bytesOf(file))
  const made = await openPages(async () => parsed, 'ko')
  const found = made.pages.map((page) => [...page.querySelectorAll('.doc-img-wrap img')]
    .map((img) => ({ img, wrap: img.closest('[data-pin-page]') }))
    .filter(({ wrap }) => !wrap || wrap.dataset.pinPage === page.dataset.pvPage)
    .map(({ img }) => place(img, page)))
  made.dispose()
  return found
}
window.inText = async (file) => {
  const originalBytes = bytesOf(file)
  const container = document.createElement('div')
  container.style.cssText = 'position:absolute;left:0;top:0;width:412px'
  document.body.append(container)
  const editor = await mountDocxEditor({
    container, parsed: await parseDocxForRead(originalBytes), originalBytes, editable: true, theme: 'light', lang: 'ko',
  })
  await Promise.all([...container.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)))
  const text = container.querySelector('.doc-page')
  const found = [...text.querySelectorAll('.doc-protected img')].map((img) => {
    const at = img.getBoundingClientRect()
    const hit = document.elementFromPoint(at.left + 40, at.top + 40)
    const next = img.closest('.doc-protected').nextElementSibling
    return {
      size: place(img, text).slice(2),
      hit: hit === img,
      clear: !next || next.getBoundingClientRect().top >= at.bottom - 1,
      marker: getComputedStyle(img.closest('.doc-protected').querySelector('.doc-image-anchor-marker')).display !== 'none',
    }
  })
  editor.destroy()
  container.remove()
  return found
}
`

interface InText {
  readonly size: number[]
  /** A finger on it reaches it. */
  readonly hit: boolean
  /** What follows begins below it. */
  readonly clear: boolean
  readonly marker: boolean
}
declare global {
  interface Window {
    onPages(file: string): Promise<number[][][]>
    inText(file: string): Promise<InText[]>
  }
}

const present = existsSync(chromium.executablePath())
describe.skipIf(!present)('pictures of whole pages', { timeout: 60_000 }, () => {
  let browser: Browser
  let page: Page
  beforeAll(async () => {
    const [script, started] = await Promise.all([pageScript(ENTRY), chromium.launch()])
    browser = started
    page = await browser.newPage({ viewport: { width: 412, height: 892 } })
    await page.route('**/*', (route) =>
      route.fulfill({ body: '<!doctype html><body></body>', contentType: 'text/html' }),
    )
    await page.goto('http://word.test/')
    const styles = ['page/page.css', 'editor/flow.css'].map((name) =>
      readFileSync(join(__dirname, '../src/renderer/editors/docx', name), 'utf8'),
    )
    await page.addStyleTag({ content: `*{box-sizing:border-box}body{margin:0}${styles.join('')}` })
    await page.addScriptTag({ content: script })
  }, 60_000)
  afterAll(async () => {
    await browser?.close()
  })
  const base64 = async (...body: string[]) =>
    Buffer.from(await pictureDocx(...body)).toString('base64')

  it('begin at the corner of the paper, in sections with margins of their own too', async () => {
    // the second differs from the first at the top only, the last one in its width too
    const file = await base64(
      picture(),
      sectionEnd(700, 900),
      words('Two'),
      NEW_PAGE,
      picture(),
      words('Text over it'),
      sectionEnd(1100, 900),
      words('Three'),
      NEW_PAGE,
      picture(),
    )
    const whole = [0, 0, PAPER.width, PAPER.height]
    const found = await page.evaluate((bytes) => window.onPages(bytes), file)
    expect(found.filter((pictures) => pictures.length > 0)).toEqual([[whole], [whole], [whole]])
  })

  it('stand in the text as wide as it is, where a finger reaches them', async () => {
    const file = await base64(words('One'), NEW_PAGE, picture(), NEW_PAGE, words('Two'))
    const [found, ...more] = await page.evaluate((bytes) => window.inText(bytes), file)
    expect(more).toEqual([])
    expect(found).toMatchObject({ hit: true, clear: true, marker: false })
    const [width, height] = found!.size as [number, number]
    expect(width).toBeGreaterThan(350)
    expect(width).toBeLessThanOrEqual(412)
    expect(height / width).toBeGreaterThan(0.9)
  })

  it('stay behind the text when they are its background', async () => {
    const file = await base64(picture(), words('Text over it'))
    const [found] = await page.evaluate((bytes) => window.inText(bytes), file)
    expect(found).toMatchObject({ clear: false, marker: true })
  })
})
