// @vitest-environment node
// The worker PDF.js runs in on the phone (editors/pdf/view/pdfWorkerEntry.ts). Web views before
// Chromium 114 and Safari 17.4 have no ArrayBuffer.prototype.transferToFixedLength, and PDF.js
// without it gives a page of text back empty, with no error.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { PDFDocument } from 'pdf-lib'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { pdfLibFontkit } from '../src/renderer/editors/sheets/pdf/fonts'
import { fillTransferToFixedLength } from '../src/renderer/editors/pdf/view/arrayBufferTransfer'

const MOBILE = fileURLToPath(new URL('../', import.meta.url))

interface Filled {
  transferToFixedLength(newLength?: number): ArrayBuffer
}

/** Bytes 1 to `length`, with the filled-in method on them. */
function filled(length: number): ArrayBuffer & Filled {
  const buffer = Uint8Array.from({ length }, (_, at) => at + 1).buffer
  const own = {}
  fillTransferToFixedLength(own)
  return Object.defineProperties(
    buffer,
    Object.getOwnPropertyDescriptors(own),
  ) as unknown as ArrayBuffer & Filled
}

const numbers = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)]

describe('transferToFixedLength, filled in', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('moves the bytes out and leaves the old buffer empty', () => {
    const buffer = filled(4)
    expect(numbers(buffer.transferToFixedLength())).toEqual([1, 2, 3, 4])
    expect(buffer.byteLength).toBe(0)
  })

  it('cuts to a shorter length and fills a longer one with zeros', () => {
    expect(numbers(filled(4).transferToFixedLength(2))).toEqual([1, 2])
    expect(numbers(filled(2).transferToFixedLength(4))).toEqual([1, 2, 0, 0])
    expect(numbers(filled(2).transferToFixedLength(0))).toEqual([])
    expect(() => filled(2).transferToFixedLength(-1)).toThrow(RangeError)
  })

  it('copies where there is no structuredClone', () => {
    vi.stubGlobal('structuredClone', undefined)
    expect(numbers(filled(4).transferToFixedLength(3))).toEqual([1, 2, 3])
    expect(numbers(filled(3).transferToFixedLength())).toEqual([1, 2, 3])
  })

  it('leaves the method of the browser alone', () => {
    const own = () => new ArrayBuffer(0)
    const prototype = { transferToFixedLength: own }
    fillTransferToFixedLength(prototype)
    expect(prototype.transferToFixedLength).toBe(own)
  })
})

const DROP = 'delete ArrayBuffer.prototype.transferToFixedLength;'

async function bundled(contents: string, banner = ''): Promise<string> {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: MOBILE, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    banner: { js: banner },
  })
  return (outputFiles[0] as { text: string }).text
}

const PAGE = `
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { letWorkerRunOnPage } from './src/renderer/editors/pdf/view/pdfWorkerOnPage'
window.darkPixels = async (workerSrc, bytes, workers = true) => {
  GlobalWorkerOptions.workerSrc = workerSrc
  if (!workers) {
    window.Worker = class { constructor() { throw new Error('no workers here') } }
    letWorkerRunOnPage(workerSrc)
  }
  const task = getDocument({ data: new Uint8Array(bytes) })
  const page = await (await task.promise).getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  await page.render({ canvas, viewport }).promise
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  let dark = 0
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 0 && data[at] < 128) dark += 1
  await task.destroy()
  return dark
}
`

declare global {
  interface Window {
    darkPixels(workerSrc: string, bytes: number[], workers?: boolean): Promise<number>
  }
}

describe.skipIf(!existsSync(chromium.executablePath()))(
  'a page of text in a web view without transferToFixedLength',
  { timeout: 60_000 },
  () => {
    let browser: Browser

    beforeAll(async () => {
      browser = await chromium.launch()
    }, 60_000)
    afterAll(() => browser?.close())

    it("is drawn by the app's worker, on the page too, and left empty by PDF.js's own", async () => {
      const files: Record<string, string> = {
        '/page.js': await bundled(PAGE, DROP),
        // Without exports, as Vite leaves it.
        '/app.js': await bundled("import './src/renderer/editors/pdf/view/pdfWorkerEntry'", DROP),
        '/own.js': await bundled("import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs'", DROP),
      }
      const pdf = await PDFDocument.create()
      pdf.registerFontkit(pdfLibFontkit as unknown as Parameters<typeof pdf.registerFontkit>[0])
      const font = await pdf.embedFont(
        readFileSync(`${MOBILE}src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2`),
        { subset: true },
      )
      pdf.addPage([300, 100]).drawText('보이는 글 Text', { x: 20, y: 40, size: 30, font })
      const bytes = [...(await pdf.save())]

      const page = await browser.newPage()
      await page.route('http://app.test/**', (route) => {
        const script = files[new URL(route.request().url()).pathname]
        return script === undefined
          ? route.fulfill({
              contentType: 'text/html',
              body: '<script type="module" src="/page.js"></script>',
            })
          : route.fulfill({ contentType: 'text/javascript', body: script })
      })
      await page.goto('http://app.test/')
      await page.waitForFunction(() => typeof window.darkPixels === 'function')
      const dark = (worker: string, workers = true) =>
        page.evaluate(([src, data, own]) => window.darkPixels(src, data, own), [
          worker,
          bytes,
          workers,
        ] as const)
      expect(await dark('/app.js')).toBeGreaterThan(500)
      // Once this fails, PDF.js does without the method and the fill can go.
      expect(await dark('/own.js')).toBe(0)
      // Last: PDF.js stays without workers from here on.
      expect(await dark('/app.js', false)).toBeGreaterThan(500)
    })
  },
)
