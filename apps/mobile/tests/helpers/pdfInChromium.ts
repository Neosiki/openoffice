/** For tests that make a PDF in a real Chromium page and read it back with PDFium. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { init } from '@embedpdf/pdfium'
import { build } from 'esbuild'

const MOBILE = fileURLToPath(new URL('../../', import.meta.url))

/**
 * `entry` (TypeScript, paths from apps/mobile) as one script, font files as data URLs.
 * `modules`: contents to use for modules of these names instead of their files (paths from
 * apps/mobile too); for the ones that only Vite can read (`import.meta.glob`).
 */
export async function pageScript(
  entry: string,
  modules: Readonly<Record<string, string>> = {},
): Promise<string> {
  const bundle = await build({
    stdin: { contents: entry, resolveDir: MOBILE, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'automatic',
    loader: {
      '.css': 'empty',
      '.png': 'dataurl',
      '.svg': 'dataurl',
      '.ttf': 'dataurl',
      '.woff': 'dataurl',
      '.woff2': 'dataurl',
    },
    plugins: [
      {
        name: 'font-urls',
        setup(setup) {
          setup.onResolve({ filter: /\?url$/ }, (args) => ({
            path: join(args.resolveDir, args.path.replace(/\?url$/, '')),
            namespace: 'font-url',
          }))
          setup.onLoad({ filter: /.*/, namespace: 'font-url' }, (args) => ({
            contents: readFileSync(args.path),
            loader: 'dataurl',
          }))
          setup.onResolve({ filter: /\?(raw|inline)$/ }, (args) => ({
            path: join(args.resolveDir, args.path.replace(/\?\w+$/, '')),
            namespace: 'raw',
          }))
          setup.onLoad({ filter: /.*/, namespace: 'raw' }, (args) => ({
            contents: readFileSync(args.path),
            loader: 'text',
          }))
          setup.onResolve({ filter: /.*/ }, (args) => {
            const name = args.path.split('/').at(-1) as string
            return name in modules ? { path: name, namespace: 'given' } : null
          })
          setup.onLoad({ filter: /.*/, namespace: 'given' }, (args) => ({
            contents: modules[args.path] as string,
            resolveDir: MOBILE,
            loader: 'ts',
          }))
        },
      },
    ],
  })
  return (bundle.outputFiles[0] as { text: string }).text
}

/** Goes into an `entry`: bytes to base64, which is how they leave the page. */
export const BASE64 = `
const base64 = (bytes) => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}
`

export interface ReadPdf {
  /** Each page's text, as search and copy get it. */
  readonly texts: string[]
  /** RGBA-sized pixels (blue first) of each page at `scale`. */
  readonly pages: { readonly width: number; readonly height: number; readonly pixels: Uint8Array }[]
  /** Pixels that are not (nearly) white, on all pages. */
  readonly painted: number
}

export async function pdfReader(): Promise<(bytes: Uint8Array, scale?: number) => ReadPdf> {
  const require = createRequire(import.meta.url)
  const wasm = readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm'))
  const pdfium = await init({ wasmBinary: new Uint8Array(wasm).buffer })
  pdfium.PDFiumExt_Init()
  const heap = () => (pdfium.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8
  return (bytes, scale = 1) => {
    const at = pdfium.pdfium.wasmExports.malloc(bytes.length)
    heap().set(bytes, at)
    const doc = pdfium.FPDF_LoadMemDocument(at, bytes.length, '')
    if (!doc) throw new Error('PDFium cannot open the PDF')
    const texts: string[] = []
    const pages: ReadPdf['pages'] = []
    let painted = 0
    for (let index = 0; index < pdfium.FPDF_GetPageCount(doc); index += 1) {
      const sheet = pdfium.FPDF_LoadPage(doc, index)
      const text = pdfium.FPDFText_LoadPage(sheet)
      const count = pdfium.FPDFText_CountChars(text)
      const buffer = pdfium.pdfium.wasmExports.malloc((count + 1) * 2 + 2)
      const units = pdfium.FPDFText_GetText(text, 0, count, buffer)
      let value = ''
      for (let unit = 0; unit < units - 1; unit += 1)
        value += String.fromCharCode(pdfium.pdfium.getValue(buffer + unit * 2, 'i16') & 0xffff)
      texts.push(value)
      pdfium.pdfium.wasmExports.free(buffer)
      pdfium.FPDFText_ClosePage(text)
      const width = Math.round(pdfium.FPDF_GetPageWidthF(sheet) * scale)
      const height = Math.round(pdfium.FPDF_GetPageHeightF(sheet) * scale)
      const bitmap = pdfium.FPDFBitmap_Create(width, height, 0)
      pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
      pdfium.FPDF_RenderPageBitmap(bitmap, sheet, 0, 0, width, height, 0, 0)
      const start = pdfium.FPDFBitmap_GetBuffer(bitmap)
      const pixels = heap().slice(start, start + width * height * 4)
      for (let pixel = 0; pixel < pixels.length; pixel += 4) {
        if (Math.min(pixels[pixel]!, pixels[pixel + 1]!, pixels[pixel + 2]!) < 250) painted += 1
      }
      pages.push({ width, height, pixels })
      pdfium.FPDFBitmap_Destroy(bitmap)
      pdfium.FPDF_ClosePage(sheet)
    }
    pdfium.FPDF_CloseDocument(doc)
    pdfium.pdfium.wasmExports.free(at)
    return { texts, pages, painted }
  }
}
