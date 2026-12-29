/**
 * The active sheet as a PDF (the XLS-T5 method), with the content the
 * desktop's "current sheet PDF" has (apps/sheets/src/renderer/page-layout-actions.ts
 * `activeSheetPrintPayload` → `handleExportPdf`).
 *
 * Same steps as the desktop: load the whole workbook when it is still
 * streaming (the desktop's full-load rule and budget), settle formulas,
 * capture the sheet's file page setup, resolve the effective setup (journal
 * over file), read the `&G` header/footer pictures, then lay the pages out with
 * the desktop's print layout. What differs is the last step: pages are laid
 * out and drawn a batch at a time (pageJob.ts) and the web view's own layout
 * becomes vector PDF pages (domToPdf.ts) instead of Chromium's `printToPDF`.
 * The result is a byte copy; nothing here touches the session, the unsaved
 * edits or the recovery copy.
 *
 * The PDF holds the pictures and charts over the cells, drawn by the desktop's
 * own code away from the grid (visualStage.ts), and no shapes or pictures inside
 * cells yet: the result counts the sheet's ones it left out (`skippedVisuals`),
 * and characters neither the bundled fonts nor the device have
 * (`stats.missingGlyphs`), for the one notice after the PDF is made.
 */
import type { PDFDocument } from 'pdf-lib'
import type { FWorksheet } from '@univerjs/sheets/facade'
import { settleFormulas } from '../../../../../../sheets/src/renderer/formula-settle'
import {
  resolveEffectivePageSetup,
  type HeaderFooterPictureSlot,
} from '../../../../../../sheets/src/renderer/print-settings'
import { t } from '../../../../../../sheets/src/renderer/i18n/locale'
import type { WorkbookFile } from '../../../../../../sheets/src/shared/desktop-api'
import type {
  LazyWorkbookState,
  UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'
import { pcFullLoad, pcLoadBudget, pcUniverSync } from '../grid/pcGridModules'
import { PdfFileWriter } from '../../shared/pdfFile'
import { TextLayerWriter } from '../../shared/textLayerPdf'
import { drawPrintPage, PrintFrame, type RenderStats } from './domToPdf'
import { defaultFaceSpecs, loadFace, pdfLibFontkit, type LoadedFace } from './fonts'
import { planPageJob } from './pageJob'
import { createSink } from './pdfSink'
import {
  DEFAULT_COLUMN_PX,
  DEFAULT_ROW_PX,
  noVisuals,
  snapshotVisuals,
  type SheetVisuals,
} from './visualStage'
import { withCellValues } from './chartValues'
import {
  pcPageBreakPreview,
  pcPrintHtml,
  type HeaderFooterPictureImage,
  type PrintWorksheet,
} from './pcPrintModules'

/** Desktop exports grid/pcGridModules.ts does not type (same modules, read through its handles). */
interface PcSheetFileState {
  ensureSheetFileState(
    state: LazyWorkbookState,
    sheetId: string,
    lazyWorkbookRef: { current: LazyWorkbookState | null },
  ): Promise<boolean>
}
const { PrintError } = pcPrintHtml
const { effectivePageBreaks } = pcPageBreakPreview
const { ensureSheetFileState } = pcUniverSync as unknown as PcSheetFileState
const { fitsFullLoad, workbookCellCounts } = pcLoadBudget

/** Pages laid out and drawn together; the next batch replaces them in the print frame. */
const DEFAULT_BATCH_PAGES = 8

export interface SheetPdfGrid {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { current: LazyWorkbookState | null }
}

export interface SheetPdfOptions {
  readonly batchPages?: number
  readonly onProgress?: (progress: { readonly done: number; readonly total: number }) => void
  readonly onMessage?: (message: string) => void
  /**
   * The document's name as the user sees it (`&F`, the PDF's name). The phone's
   * workbook file is the engine's working copy, whose name is not the document's.
   */
  readonly documentName?: string
  /** Overrides the bundled fonts (tests). */
  readonly faces?: readonly LoadedFace[]
}

export interface SheetPdfTimings {
  /** Full load and formula settling (desktop rule). */
  loadMs: number
  planMs: number
  /** Desktop page layout (cell reads and markup). */
  layoutMs: number
  /** Web view layout and drawing into the PDF. */
  drawMs: number
  saveMs: number
  totalMs: number
}

export interface SheetPdfResult {
  readonly fileName: string
  readonly sheetName: string
  readonly pageCount: number
  readonly scale: number
  readonly stats: RenderStats
  /** The sheet's pictures, charts and shapes the PDF does not hold. */
  readonly skippedVisuals: number
  readonly timings: SheetPdfTimings
  /** Largest JS heap seen between batches (MB), where the engine reports it. */
  readonly peakHeapMb: number | null
}

/** The sheet ready to lay out, prepared the way the desktop prepares it. */
interface PreparedSheet {
  readonly worksheet: PrintWorksheet
  /** The objects over the cells, drawn and ready to lay out. */
  readonly visuals: SheetVisuals
  /** Objects of this sheet the PDF does not draw. */
  readonly notDrawn: number
  readonly setup: ReturnType<typeof resolveEffectivePageSetup>
  readonly breaks: { rowBreaks: number[]; colBreaks: number[] } | null
  readonly fileName: string
  readonly sheetName: string
  readonly pictures: Map<string, HeaderFooterPictureImage>
  /** Full load and formula settling took this long (ms). */
  readonly loadMs: number
}

/**
 * The desktop's `activeSheetPrintPayload` steps up to the layout: full load
 * under the desktop's budget (else the desktop's refusal), formulas settled,
 * the file page setup captured, journal over file, header/footer pictures.
 */
async function prepareActiveSheet(
  grid: SheetPdfGrid,
  say: (message: string) => void,
  documentName: string | undefined,
): Promise<PreparedSheet> {
  const started = performance.now()
  const { runtime, lazyWorkbookRef } = grid
  const activeSheet = (): FWorksheet | null =>
    runtime.univerAPI.getActiveWorkbook()?.getActiveSheet() ?? null
  if (!activeSheet()) throw new PrintError(t('appActiveSheetUnavailable'))
  const state = lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) {
    if (!fitsFullLoad(workbookCellCounts(state.file.sheets))) {
      throw new PrintError(t('appPrintWorkbookTooLarge'))
    }
    say(t('appPdfNeedsFullLoad'))
    await pcFullLoad.startFullLoad(runtime, lazyWorkbookRef, say)
    if (lazyWorkbookRef.current !== state || !state.flags.preloadComplete) {
      throw new PrintError(t('appPdfExportFailed'))
    }
  }
  await settleFormulas(runtime)
  const worksheet = activeSheet()
  if (!worksheet) throw new PrintError(t('appActiveSheetUnavailable'))
  const loadMs = performance.now() - started

  say(t('appPdfRendering'))
  const sheetId = worksheet.getSheetId()
  if (state) await ensureSheetFileState(state, sheetId, lazyWorkbookRef)
  const journal = state?.editJournal.pageSetup.get(sheetId) ?? {}
  const fileSetup = state?.sheetFilePageSetups.get(sheetId) ?? null
  const fileSheet = state?.file.sheets.find((sheet) => sheet.id === sheetId)
  const setup = resolveEffectivePageSetup(
    journal,
    fileSetup,
    {
      ...(fileSheet?.printArea === undefined ? {} : { printArea: fileSheet.printArea }),
      ...(fileSheet?.printTitles === undefined ? {} : { printTitles: fileSheet.printTitles }),
    },
    state?.editJournal.structuralOps.get(sheetId) ?? [],
  )
  const fileName = (documentName ?? state?.file.name ?? 'Book1').replace(/\.[^.]+$/, '')
  const pictures = state
    ? await loadHeaderFooterPictures(state.file.sessionId, setup.headerFooterPictures)
    : new Map<string, HeaderFooterPictureImage>()
  const objects = state?.file.visuals.filter((visual) => visual.sheetId === sheetId) ?? []
  const drawable = objects.filter(
    (visual) => visual.kind === 'image' || (visual.kind === 'chart' && visual.chart),
  )
  let visuals: SheetVisuals
  try {
    const current: WorkbookFile['visuals'] = []
    for (const visual of drawable)
      current.push(state ? await withCellValues(runtime, state, visual) : visual)
    visuals = await snapshotVisuals(
      runtime,
      { sessionId: state?.file.sessionId ?? '' },
      current,
      sheetId,
    )
  } catch (reason) {
    // The cells still make a PDF; the notice counts what is not in it.
    console.warn('pictures and charts left out of the PDF', reason)
    visuals = noVisuals(drawable.length)
  }
  return {
    worksheet: beyondGrid(worksheet as unknown as PrintWorksheet, {
      rows: worksheet.getMaxRows(),
      columns: worksheet.getMaxColumns(),
    }),
    visuals,
    notDrawn:
      objects.length -
      drawable.length +
      visuals.failed +
      // Pictures inside cells: the desktop's print layout has none either.
      (state?.file.sheets.find((sheet) => sheet.id === sheetId)?.cellImages?.length ?? 0),
    setup,
    breaks: state ? effectivePageBreaks(state, sheetId) : null,
    fileName,
    sheetName: worksheet.getSheetName(),
    pictures,
    loadMs,
  }
}

/**
 * The sheet with empty rows and columns past the end of the phone's grid. A picture can lie
 * there; the desktop grows its grid for it, the phone's stays as it is.
 */
export function beyondGrid(
  worksheet: PrintWorksheet,
  grid: { readonly rows: number; readonly columns: number },
): PrintWorksheet {
  const inside = (row: number, column: number) => row < grid.rows && column < grid.columns
  const real = worksheet.getSheet?.()
  const block = (row: number, column: number, rows: number, columns: number) => {
    const height = Math.min(rows, grid.rows - row)
    const width = Math.min(columns, grid.columns - column)
    const range = height > 0 && width > 0 ? worksheet.getRange(row, column, height, width) : null
    const padded = <T>(values: T[][] | undefined, empty: T): T[][] =>
      Array.from({ length: rows }, (_, r) =>
        Array.from({ length: columns }, (_, c) => values?.[r]?.[c] ?? empty),
      )
    return {
      getDisplayValues: () => padded(range?.getDisplayValues(), ''),
      getValues: () => padded<unknown>(range?.getValues(), ''),
      getCellDataGrid: () => padded(range?.getCellDataGrid?.(), null),
    }
  }
  return {
    getLastRow: () => worksheet.getLastRow(),
    getLastColumn: () => worksheet.getLastColumn(),
    getRowHeight: (row) => (row < grid.rows ? worksheet.getRowHeight(row) : DEFAULT_ROW_PX),
    getColumnWidth: (column) =>
      column < grid.columns ? worksheet.getColumnWidth(column) : DEFAULT_COLUMN_PX,
    ...(real
      ? {
          getSheet: () => ({
            getRowVisible: (row: number) => row >= grid.rows || real.getRowVisible(row),
            getColVisible: (column: number) => column >= grid.columns || real.getColVisible(column),
          }),
        }
      : {}),
    getMergedRanges: () => worksheet.getMergedRanges(),
    getRange: ((row: number, column: number, rows?: number, columns?: number) => {
      if (rows === undefined || columns === undefined) {
        return inside(row, column)
          ? worksheet.getRange(row, column)
          : { getCellStyleData: () => null }
      }
      return row + rows <= grid.rows && column + columns <= grid.columns
        ? worksheet.getRange(row, column, rows, columns)
        : block(row, column, rows, columns)
    }) as PrintWorksheet['getRange'],
  }
}

/**
 * Reference for the prototype comparison: the desktop's whole-job print HTML
 * for the active sheet (what `handleExportPdf` hands to `printToPDF`), within
 * the desktop's own print limits.
 */
export async function desktopPrintHtml(grid: SheetPdfGrid, documentName?: string): Promise<string> {
  const sheet = await prepareActiveSheet(grid, () => undefined, documentName)
  const document = pcPrintHtml.layoutSheetPrint(
    sheet.worksheet,
    sheet.setup,
    sheet.fileName,
    sheet.sheetName,
    sheet.pictures,
    { visuals: [], css: '' },
    { breaks: sheet.breaks, selection: null, now: new Date() },
  )
  return pcPrintHtml.assemblePrintHtml([document]).html
}

/**
 * Makes the PDF and hands it to `write` piece by piece as its pages are drawn, so neither
 * its pictures nor its pages stand in memory whole.
 */
export async function exportActiveSheetPdf(
  grid: SheetPdfGrid,
  write: (bytes: Uint8Array) => Promise<void>,
  options: SheetPdfOptions = {},
): Promise<SheetPdfResult> {
  const started = performance.now()
  const timings: SheetPdfTimings = {
    loadMs: 0,
    planMs: 0,
    layoutMs: 0,
    drawMs: 0,
    saveMs: 0,
    totalMs: 0,
  }
  const say = options.onMessage ?? (() => undefined)
  const sheet = await prepareActiveSheet(grid, say, options.documentName)
  timings.loadMs = sheet.loadMs
  const planStarted = performance.now()
  const { worksheet: printWorksheet, setup, fileName, pictures } = sheet
  const plan = planPageJob({
    worksheet: printWorksheet,
    setup,
    breaks: sheet.breaks,
    fileName,
    sheetName: sheet.sheetName,
    pictures,
    visuals: sheet.visuals.snapshot,
    now: new Date(),
  })
  timings.planMs = performance.now() - planStarted

  const faces = options.faces ?? (await loadBundledFaces())
  const file = await PdfFileWriter.create(write)
  const { pdf } = file
  pdf.registerFontkit(pdfLibFontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  pdf.setTitle(`${fileName} - ${sheet.sheetName}`)
  const unseen = new TextLayerWriter(pdf)
  const sink = createSink(pdf, faces, unseen, {
    written: () => file.writeStreams(),
    pictures: sheet.visuals.pictures,
  })
  const frame = new PrintFrame(faces)
  let peakHeapMb: number | null = null
  const sampleHeap = () => {
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
    if (!memory) return
    const mb = memory.usedJSHeapSize / 1048576
    peakHeapMb = Math.max(peakHeapMb ?? 0, Math.round(mb))
  }
  try {
    const batches = plan.batches(options.batchPages ?? DEFAULT_BATCH_PAGES)
    let done = 0
    for (;;) {
      const layoutStarted = performance.now()
      const next = batches.next()
      timings.layoutMs += performance.now() - layoutStarted
      if (next.done) break
      const drawStarted = performance.now()
      const pages = await frame.load(next.value.html)
      for (const pageElement of pages) {
        await drawPrintPage(frame, pageElement, plan.paper, sink, sheet.visuals.texts)
        await file.writeStreams()
      }
      frame.clear()
      timings.drawMs += performance.now() - drawStarted
      done += next.value.pages.length
      sampleHeap()
      options.onProgress?.({ done, total: plan.pages.length })
      // Let the screen and the collector breathe between batches.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  } finally {
    frame.dispose()
  }
  const saveStarted = performance.now()
  unseen.finish()
  await file.finish()
  timings.saveMs = performance.now() - saveStarted
  sampleHeap()
  timings.totalMs = performance.now() - started
  return {
    fileName: `${fileName}.pdf`,
    sheetName: sheet.sheetName,
    pageCount: plan.pages.length,
    scale: plan.scale,
    stats: sink.stats,
    skippedVisuals: sheet.notDrawn + sink.stats.skippedVisuals,
    timings,
    peakHeapMb,
  }
}

async function loadBundledFaces(): Promise<LoadedFace[]> {
  const specs = await defaultFaceSpecs()
  return Promise.all(
    specs.map(async (spec) => {
      const response = await fetch(spec.url)
      if (!response.ok) throw new Error(`Font ${spec.id} unavailable (${response.status}).`)
      return loadFace(spec, new Uint8Array(await response.arrayBuffer()))
    }),
  )
}

/**
 * The desktop's `loadHeaderFooterPictures` (page-layout-actions.ts) without
 * the metafile step: EMF/WMF pictures need the desktop's metafile renderer,
 * so on the phone such a slot prints nothing for now (PNG and JPEG print).
 */
async function loadHeaderFooterPictures(
  sessionId: string,
  slots: readonly HeaderFooterPictureSlot[],
): Promise<Map<string, HeaderFooterPictureImage>> {
  const pictures = new Map<string, HeaderFooterPictureImage>()
  await Promise.all(
    slots.map(async (slot) => {
      try {
        const media = await window.desktopApi.readWorkbookMedia({ sessionId, visualId: slot.id })
        if (!/^image\/(png|jpe?g)$/i.test(media.mediaType)) return
        pictures.set(slot.position, {
          dataUrl: `data:${media.mediaType};base64,${media.base64}`,
          widthPt: slot.widthPt,
          heightPt: slot.heightPt,
        })
      } catch (reason: unknown) {
        console.warn(`header/footer picture unavailable (${slot.position})`, reason)
      }
    }),
  )
  return pictures
}
