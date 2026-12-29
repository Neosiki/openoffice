/**
 * The phone's PDF tools engine: what the tools screens hand it and what they
 * get back (spec 6). The work runs in one module worker (worker.ts) that
 * hosts the pure core (core.ts); client.ts is the screen-side handle.
 */
import type { InspectResult, PdfToolId, PdfToolOptions } from '@genoffice/pdf-ops'

export type { PdfToolId, PdfToolOptions }
export type { InspectResult }

/**
 * A file picked for a tool. Structurally the same as the home screen's
 * PdfToolInput (name, mime, sizeBytes?, readBytes): every call reads the file
 * again, so the engine reads one input at a time and drops it when done. The
 * bytes are handed to the worker without a copy (their buffer is detached),
 * so `readBytes` must return a fresh array on every call.
 */
export interface ToolFile {
  readonly name: string
  readonly mime: string
  readBytes(): Promise<Uint8Array>
}

export type ToolResultMime =
  | 'application/pdf'
  | 'text/plain'
  | 'application/zip'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'image/png'
  | 'image/jpeg'

/** A file a tool made, kept in memory until the user opens, shares or saves it */
export interface ToolResultFile {
  readonly name: string
  readonly mime: ToolResultMime
  readonly bytes: Uint8Array
}

export type ToolRunFailure =
  | 'no-text'
  | 'no-annots'
  | 'annots-locked'
  | 'not-smaller'
  | 'no-bookmarks'
  | 'wrong-password'
  | 'no-ocr-changes'
  | 'offline-ocr'
  | 'failed'
  | 'repair-failed'
  | 'too-large'
  | 'stopped'

export type ToolRunOutcome =
  | {
      ok: true
      files: ToolResultFile[]
      /** compress: the original file's size in bytes */
      sizeBefore?: number
      /** split by size: 1-based pages that alone are larger than the size asked for */
      oversizedPages?: number[]
      /** stripAnnots: annotations that stayed because they are locked */
      lockedKept?: number
      /** ocr: counts of newly recognized pages and skipped pages that already had text */
      ocrSummary?: { ocredPages: number; skippedPages: number }
    }
  | { ok: false; reason: ToolRunFailure }

/** A blank-page candidate to show: 1-based page, why, an RGBA thumbnail (null past the first ones) */
export interface BlankCandidateView {
  page: number
  reason: 'empty' | 'nearly-white'
  thumb: ImageData | null
}

export type BlankPagesOutcome =
  | { ok: true; pageCount: number; candidates: BlankCandidateView[] }
  | { ok: false; reason: 'stopped' | 'failed' | 'too-large' }

/** Unrotated page geometry matching apps/pdf/src/shared/page-geom.ts PageGeom */
export interface OcrPageGeom {
  pw: number
  ph: number
  rot: number
  x0?: number
  y0?: number
}

/** One rendered PDF page ready for on-device text recognition */
export interface OcrPageRender {
  pageIndex: number
  pageNum: number
  width: number
  height: number
  widthPt: number
  heightPt: number
  geom: OcrPageGeom
  imageBytes: Uint8Array
}

export interface OcrScanOptions {
  applyPages?: string
  reocrExisting?: boolean
}

export type OcrPageCallbackResult = { ok: true } | { ok: false; reason: 'offline-ocr' | 'failed' }

export type OcrScanOutcome =
  | { ok: true; skippedPages: number }
  | { ok: false; reason: 'stopped' | 'failed' | 'too-large' | 'offline-ocr' }

/** What a PDF can be changed into: Word, Excel, a picture of each page, plain text */
export type ConvertFormat = 'docx' | 'xlsx' | 'png' | 'jpg' | 'txt'

export interface ConvertOptions {
  format: ConvertFormat
  /** the pages as typed ("1-3, 7"); absent or blank for all of them */
  pages?: string
  /** the password that opens the file, if it takes one */
  password?: string
  /** png, jpg: dots per inch, 200 when absent */
  dpi?: number
  /** jpg: quality from 1 to 100, 80 when absent */
  quality?: number
  /**
   * docx: go on with a document that has no text at all. The file then holds a
   * picture of every page, and is slow and heavy to make; without this it is
   * refused as 'no-text'.
   */
  scanAsPictures?: boolean
}

/** What became of one page */
export interface ConvertedPage {
  /** 1-based, of the PDF */
  page: number
  /**
   * ok: carried over. scanned: a picture of a page, with no text to carry over.
   * degraded: something on it could not be carried over in its place (`reason`).
   * Of these two, Word holds a picture of the page, Excel a line saying so,
   * and plain text nothing. A page that could not be drawn has no picture file.
   * lost: counted in the PDF, but not in the file. Excel has the line, the
   * others nothing.
   */
  status: 'ok' | 'scanned' | 'degraded' | 'lost'
  /** degraded: pdf2docx's name for it ('low-confidence', 'graphics-lost', …), 'unreadable' when it
   * could not be drawn; lost: 'page-missing' */
  reason?: string
  /** png, jpg: what a page too large for the dots per inch asked for was drawn at */
  dpi?: number
}

export type ConvertFailure =
  /** none was given and the file needs one, or it is not the right one */
  | 'wrong-password'
  /** `pages` is no list of pages this file has */
  | 'bad-pages'
  /** docx, xlsx, txt: these pages hold no text, as in a scan: it has to be recognized first */
  | 'no-text'
  | 'too-large'
  | 'stopped'
  | 'failed'

export type ConvertOutcome =
  | {
      ok: true
      /** one file; pictures: one for each page, in order */
      files: ToolResultFile[]
      /** pages of the PDF */
      pageCount: number
      /** the pages asked for, in order */
      pages: ConvertedPage[]
      /** most of these pages are scans: the result has to say that it holds pictures, not text */
      scannedDocument: boolean
      /** pdf2docx's own notes, in English: for a log, not for the screen */
      warnings: string[]
    }
  | { ok: false; reason: ConvertFailure }

export interface PdfToolsEngine {
  /** What a picked file is for `tool` (page count or problem), and its size */
  inspect(file: ToolFile, tool: PdfToolId): Promise<InspectResult & { sizeBytes: number }>
  /** Run `tool` on `files` with options from its sheet (checked again here) */
  run(
    tool: PdfToolId,
    files: readonly ToolFile[],
    options: PdfToolOptions,
    onProgress?: (done: number, total: number) => void,
  ): Promise<ToolRunOutcome>
  /** The blank-page candidates of a PDF; nothing is removed */
  findBlankPages(
    file: ToolFile,
    onProgress?: (done: number, total: number) => void,
  ): Promise<BlankPagesOutcome>
  /** Render target pages at 200 DPI (max 2400px) one at a time for on-device OCR */
  scanForOcr(
    file: ToolFile,
    options: OcrScanOptions,
    onPage: (page: OcrPageRender) => Promise<OcrPageCallbackResult>,
    onProgress?: (done: number, total: number) => void,
  ): Promise<OcrScanOutcome>
  /**
   * The pages of a PDF as another kind of file. Progress counts the pages
   * asked for; Word and Excel take a moment more after the last one.
   */
  convert(
    file: ToolFile,
    options: ConvertOptions,
    onProgress?: (done: number, total: number) => void,
  ): Promise<ConvertOutcome>
  /** One ZIP holding `files` (split parts, pictures of pages), named `zipName` */
  zip(files: readonly ToolResultFile[], zipName: string): Promise<ToolResultFile>
  /** End the worker now: the pending and queued calls settle as stopped; the next call starts a fresh worker */
  stop(): void
  /** Stop and let the engine go; later calls settle as stopped */
  dispose(): void
}
