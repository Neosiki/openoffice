import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { uprightPageRules } from '@genoffice/electron-utils/print-upright'
import { isNativeWayland } from '@genoffice/electron-utils/print-window'
import { MAX_PRINT_CHARS, MAX_PRINT_PAGES } from '../shared/ipc'
import type { PrintJob, PrintPage } from '../shared/ipc'

/**
 * Printing a document: the pages as the editor draws them for print (SVG), one after
 * another in one HTML page sized page by page, which a hidden window with scripts off
 * turns into a PDF or hands to the system print dialog.
 */

/** Paper sides in mm: ISO A3–A5, JIS B4–B5, US Letter, Legal and Tabloid. */
const PAPER_SIDES_MM = [148, 182, 210, 215.9, 257, 279.4, 297, 355.6, 364, 420, 431.8]
/**
 * A side within this of a paper side is that side. The file keeps lengths in whole
 * HWPUNIT and the editor gives pages to a tenth of a pixel, so an A4 page comes out
 * 296.99 mm; printed so, a printer takes it for a paper it does not have.
 */
const PAPER_SNAP_MM = 0.05

/** A page side in CSS pixels as mm, on the paper side it is meant to be when it is one. */
export function sideMm(px: number): number {
  const mm = (px * 25.4) / 96
  const paper = PAPER_SIDES_MM.find((side) => Math.abs(side - mm) <= PAPER_SNAP_MM)
  return paper ?? Math.round(mm * 1000) / 1000
}

/**
 * The page's ids made its own: every page names its clip paths from the same counter, so
 * pages put in one HTML would clip with each other's. References go with them.
 */
export function ownIds(svg: string, prefix: string): string {
  return svg
    .replace(/\bid="([^"]+)"/g, (_, id: string) => `id="${prefix}${id}"`)
    .replace(/url\(#([^)\s]+)\)/g, (_, id: string) => `url(#${prefix}${id})`)
    .replace(/\bhref="#([^"]+)"/g, (_, id: string) => `href="#${prefix}${id}"`)
}

/**
 * A line exactly as the engine draws a solid one: no dash, no marker, nothing else on it. Pages
 * drawn for print have `crispEdges` on the thin ones.
 */
const SOLID_LINE =
  /<line x1="(-?[\d.]+)" y1="(-?[\d.]+)" x2="(-?[\d.]+)" y2="(-?[\d.]+)" stroke="([^"]+)" stroke-width="([\d.]+)"(?: shape-rendering="crispEdges")?\/>/g

/** Ends this close (px) are level: the engine's own sums leave that much behind. */
const LEVEL_PX = 0.005

const coord = (value: number) => String(Math.round(value * 10_000) / 10_000)

/**
 * The page with its level and upright solid lines as filled bars of the same place and
 * width. A table border is often 0.12 mm (0.36 pt); as a stroke it is smoothed into
 * grey on the way to the printer, and a black-and-white laser printer breaks grey into
 * dots, so the border can fade or vanish. A fill is what letters are and stays solid.
 */
export function solidLinesAsBars(svg: string): string {
  return svg.replace(SOLID_LINE, (line, ...found: string[]) => {
    const [x1, y1, x2, y2, , width] = found.map(Number)
    const stroke = found[4]
    const bar = (x: number, y: number, w: number, h: number) =>
      `<rect x="${coord(x)}" y="${coord(y)}" width="${coord(w)}" height="${coord(h)}" fill="${stroke}"/>`
    if (Math.abs(y1 - y2) <= LEVEL_PX) {
      return bar(Math.min(x1, x2), (y1 + y2) / 2 - width / 2, Math.abs(x2 - x1), width)
    }
    if (Math.abs(x1 - x2) <= LEVEL_PX) {
      return bar((x1 + x2) / 2 - width / 2, Math.min(y1, y2), width, Math.abs(y2 - y1))
    }
    return line
  })
}

/** The pages as they go to a printer; a saved PDF keeps them as the editor draws them. */
export const pagesForPrinter = (pages: PrintPage[]): PrintPage[] =>
  pages.map((page) => ({ ...page, svg: solidLinesAsBars(page.svg) }))

/** The picture types written out as files; any other picture stays in the page. */
const IMAGE_FILE_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]*)$/

/** The file a picture of the job is written to, or null when it stays a data URL. */
export function imageFile(dataUrl: string, index: number): { name: string; bytes: Buffer } | null {
  const match = DATA_URL.exec(dataUrl)
  const ext = match ? IMAGE_FILE_EXT[match[1]] : undefined
  if (!match || !ext) return null
  return { name: `image-${index}.${ext}`, bytes: Buffer.from(match[2], 'base64') }
}

/** Why a job from the renderer is not printed, or null when it may be. */
export function badJob(job: unknown): string | null {
  if (!job || typeof job !== 'object') return 'not a print job'
  const { mode, pages, images } = job as Partial<PrintJob>
  if (mode !== 'pdf' && mode !== 'print') return 'unknown print mode'
  if (!Array.isArray(pages) || pages.length === 0) return 'no pages'
  if (pages.length > MAX_PRINT_PAGES) return 'too many pages'
  if (!Array.isArray(images) || images.some((image) => typeof image !== 'string')) {
    return 'bad pictures'
  }
  let chars = images.reduce((sum, image) => sum + image.length, 0)
  for (const page of pages as unknown[]) {
    const { svg, width, height } = (page ?? {}) as Partial<PrintPage>
    if (typeof svg !== 'string' || !svg.trimStart().startsWith('<svg')) return 'bad page'
    if (!isSide(width) || !isSide(height)) return 'bad page size'
    chars += svg.length
  }
  if (chars > MAX_PRINT_CHARS) return 'too large'
  return null
}

const isSide = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 100_000

/** Pages and pictures load from the job's own folder; nothing else is fetched or run. */
const PRINT_CSP =
  "default-src 'none'; img-src file: data:; style-src 'unsafe-inline'; font-src file: data:; " +
  "base-uri 'none'; form-action 'none'"

const mm = (value: number) => `${value}mm`

/** A page's size in mm, on the paper sides it is meant to be. */
export const pageMm = (page: Pick<PrintPage, 'width' | 'height'>) => ({
  width: sideMm(page.width),
  height: sideMm(page.height),
})

/**
 * The HTML of the pages: each page on a paper of its own size with no margin, the page's
 * pictures pointing at `picture(i)` (a file name next to the HTML, or the data URL).
 * `forPrinter` puts every page on upright paper, for a job a printer takes one paper for.
 */
export function printableHtml(
  pages: PrintPage[],
  picture: (index: number) => string,
  forPrinter = false,
): string {
  const rules: string[] = []
  const body: string[] = []
  pages.forEach((page, index) => {
    if (forPrinter) {
      rules.push(
        ...uprightPageRules({
          page: `p${index}`,
          paper: `.p${index}`,
          sheet: `.page.p${index} > svg`,
          ...pageMm(page),
          unit: 'mm',
        }),
      )
    } else {
      const width = mm(sideMm(page.width))
      const height = mm(sideMm(page.height))
      rules.push(`@page p${index} { size: ${width} ${height}; margin: 0; }`)
      rules.push(`.p${index} { page: p${index}; width: ${width}; height: ${height}; }`)
    }
    const svg = ownIds(page.svg, `p${index}-`).replace(
      /\bhref="ieum-image:(\d+)"/g,
      (_, n: string) => `href="${picture(Number(n))}"`,
    )
    body.push(`<div class="page p${index}">${svg}</div>`)
  })
  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${PRINT_CSP}">`,
    // what is printed is the document: the same in either app theme
    '<style>',
    '* { margin: 0; padding: 0; }',
    'body { background: #fff; }',
    '.page { overflow: hidden; break-after: page; }',
    '.page:last-child { break-after: auto; }',
    '.page > svg { display: block; width: 100%; height: 100%; }',
    ...rules,
    '</style>',
    '</head>',
    `<body>${body.join('')}</body>`,
    '</html>',
  ].join('\n')
}

export type PrintWindow = Pick<
  BrowserWindow,
  'loadFile' | 'show' | 'focus' | 'isDestroyed' | 'destroy'
> & {
  once(event: 'closed', listener: () => void): unknown
  webContents: Pick<BrowserWindow['webContents'], 'printToPDF' | 'print'>
}

/** The job's pictures as files in `dir`: what each one is called in the HTML next to them. */
export function writeJobImages(dir: string, images: string[]): Promise<string[]> {
  return Promise.all(
    images.map(async (dataUrl, index) => {
      const file = imageFile(dataUrl, index)
      if (!file) return dataUrl
      await writeFile(join(dir, file.name), file.bytes)
      return file.name
    }),
  )
}

/**
 * Put the job in a folder of its own (the HTML and its pictures), load it in the window
 * `createWindow` makes (hidden, scripts off) and run `use` on it. The window and the
 * folder are gone afterwards, whatever happened.
 */
async function withPrintWindow<T>(
  job: PrintJob,
  createWindow: () => PrintWindow,
  use: (win: PrintWindow) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'ieum-hwp-print-'))
  let win: PrintWindow | undefined
  try {
    const names = await writeJobImages(dir, job.images)
    const htmlPath = join(dir, 'print.html')
    await writeFile(
      htmlPath,
      printableHtml(job.pages, (index) => names[index] ?? ''),
      'utf8',
    )
    win = createWindow()
    await win.loadFile(htmlPath)
    return await use(win)
  } finally {
    if (win && !win.isDestroyed()) win.destroy()
    await rm(dir, { recursive: true, force: true })
  }
}

/** The pages as PDF bytes, each page on its own paper. */
export function printJobToPdf(job: PrintJob, createWindow: () => PrintWindow): Promise<Buffer> {
  return withPrintWindow(job, createWindow, (win) =>
    win.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    }),
  )
}

/**
 * The pages to the system print dialog. Resolves when the dialog is done: true when they
 * were sent to a printer, false when the user canceled.
 */
export function printJobToPrinter(
  job: PrintJob,
  createWindow: () => PrintWindow,
  nativeWayland = isNativeWayland(),
): Promise<boolean> {
  return withPrintWindow(
    { ...job, pages: pagesForPrinter(job.pages) },
    createWindow,
    (win) =>
      new Promise<boolean>((resolve, reject) => {
        // on Wayland the dialog of a hidden window ends the app (printHtmlDocument), and
        // print() never answers for a window closed under its dialog
        if (nativeWayland) {
          win.show()
          win.focus()
          win.once('closed', () => resolve(false))
        }
        win.webContents.print(
          { silent: false, printBackground: true, margins: { marginType: 'none' } },
          (sent, reason) => {
            if (sent || /cancel/i.test(reason)) resolve(sent)
            else reject(new Error(reason || 'print failed'))
          },
        )
      }),
  )
}
