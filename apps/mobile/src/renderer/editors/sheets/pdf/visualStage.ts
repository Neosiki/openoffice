/**
 * The floating objects of a sheet for its PDF, drawn by the desktop's own code
 * without touching the grid.
 *
 * On the desktop the objects are already on the grid and the print layout
 * copies them from there. The phone's grid holds only pictures, and putting
 * more on it, even for a moment, would go through the grid's commands (undo,
 * unsaved changes) and could be left half done. So the desktop's installer
 * (`installWorkbookVisuals`) is handed a grid that only answers questions: it
 * works out where each object goes and hands over the component that draws it,
 * and those are drawn in a hidden page of their own, then copied the way the
 * desktop copies them (`snapshotPrintVisuals`).
 */
import { createElement, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { WorkbookFile } from '../../../../../../sheets/src/shared/desktop-api'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { pcWorkbookVisuals } from '../grid/pcGridModules'
import { drawVisual, type SeenText } from './visualPicture'
import {
  pcPrintVisuals,
  type InstalledVisualFrame,
  type PrintVisual,
  type PrintVisualSnapshot,
} from './pcPrintModules'

type Visual = WorkbookFile['visuals'][number]

/** Longest wait for pictures to arrive from the file. */
const SETTLE_MS = 15_000
const POLL_MS = 40
/** Objects drawn at once: a photo's bytes are in the script's memory until it is drawn. */
const DRAWN_TOGETHER = 4
/** Sizes of a row and a column the grid does not have (yet), px. */
export const DEFAULT_ROW_PX = 20
export const DEFAULT_COLUMN_PX = 64

export type PictureSources = ReadonlyMap<string, () => Promise<Blob>>

export interface SheetVisuals {
  readonly snapshot: PrintVisualSnapshot
  /** The text seen in a chart, by the address of its picture. */
  readonly texts: ReadonlyMap<string, VisualText>
  /** Where the bytes of each picture come from, by its address in the markup. */
  readonly pictures: PictureSources
  /** Objects that could not be drawn. */
  readonly failed: number
}

/** Text of a picture that was drawn here, in px of its box. */
export interface VisualText {
  readonly width: number
  readonly height: number
  readonly texts: readonly SeenText[]
}

interface PlacedVisual {
  readonly frame: InstalledVisualFrame
  readonly component: ComponentType
}

/** What the desktop's installer would put on the sheet, and where; the grid stays as it is. */
export function placeVisuals(
  runtime: UniverRuntime,
  file: Pick<WorkbookFile, 'sessionId'>,
  visuals: readonly Visual[],
  sheetId: string,
): PlacedVisual[] {
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  if (!sheet || visuals.length === 0) return []
  const components = new Map<string, ComponentType>()
  let rows = sheet.getMaxRows()
  let columns = sheet.getMaxColumns()
  const [realRows, realColumns] = [rows, columns]
  const question = {
    getMaxRows: () => rows,
    getMaxColumns: () => columns,
    // The desktop grows its grid for objects past the data. Here only the answer grows.
    setRowCount: (count: number) => void (rows = count),
    setColumnCount: (count: number) => void (columns = count),
    getRowHeight: (row: number) => (row < realRows ? sheet.getRowHeight(row) : DEFAULT_ROW_PX),
    getColumnWidth: (column: number) =>
      column < realColumns ? sheet.getColumnWidth(column) : DEFAULT_COLUMN_PX,
    getSheet: () => ({
      getConfig: () => ({ rightToLeft: sheet.getSheet().getConfig().rightToLeft }),
    }),
    getRange: () => null,
    addFloatDomToRange: () => null,
  }
  const answers = {
    univerAPI: {
      getActiveWorkbook: () => ({
        getSheetBySheetId: (id: string) => (id === sheetId ? question : null),
      }),
      registerComponent: (key: string, component: ComponentType) => {
        components.set(key, component)
        return { dispose: () => undefined }
      },
    },
  } as unknown as UniverRuntime
  pcWorkbookVisuals.installWorkbookVisuals(
    answers,
    { sessionId: file.sessionId, visuals: [...visuals] },
    sheetId,
  )
  return pcWorkbookVisuals.installedVisualFrames(sheetId).flatMap((frame) => {
    const component = components.get(`xlsx-${file.sessionId}-${frame.visual.id}`)
    return component ? [{ frame, component }] : []
  })
}

/** Draws `visuals` in a hidden page and copies them for the desktop's print layout. */
export async function snapshotVisuals(
  runtime: UniverRuntime,
  file: Pick<WorkbookFile, 'sessionId'>,
  visuals: readonly Visual[],
  sheetId: string,
): Promise<SheetVisuals> {
  const names = new PictureNames()
  const named = visuals.map((visual) => names.named(file.sessionId, visual))
  const placed = placeVisuals(runtime, file, named, sheetId)
  if (placed.length === 0) return noVisuals(visuals.length)
  // As text: read as a style sheet, it would bring the desktop's fonts into the app.
  const { default: desktopCss } =
    await import('../../../../../../sheets/src/renderer/styles.css?raw')
  const iframe = document.createElement('iframe')
  // No scripts run in it; same origin lets the app draw into it and read it.
  iframe.setAttribute('sandbox', 'allow-same-origin')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.tabIndex = -1
  iframe.style.cssText =
    'position:fixed;left:-30000px;top:0;width:1600px;height:1200px;border:0;visibility:hidden;pointer-events:none'
  document.body.appendChild(iframe)
  try {
    const stage = iframe.contentDocument
    if (!stage) throw new Error('The hidden page has no document.')
    stage.documentElement.dataset.theme = 'light'
    const style = stage.createElement('style')
    // No fonts of its own: a chart's picture (visualPicture.ts) can only be drawn with the
    // device's fonts, and has to be laid out with the same ones.
    style.textContent = desktopCss.replace(/@font-face\s*\{[^}]*\}/g, '')
    stage.head.appendChild(style)
    const css = new Set<string>()
    const texts = new Map<string, VisualText>()
    const drawn: PrintVisual[] = []
    for (let at = 0; at < placed.length; at += DRAWN_TOGETHER) {
      const group = placed.slice(at, at + DRAWN_TOGETHER)
      css.add(await drawGroup(stage, group, { drawn, texts, names }))
    }
    return {
      snapshot: { visuals: drawn, css: [...css].join('\n') },
      texts,
      pictures: names.sources,
      failed: visuals.length - drawn.length,
    }
  } finally {
    iframe.remove()
  }
}

/** A sheet without objects in its PDF; `failed` of them could not be drawn. */
export const noVisuals = (failed: number): SheetVisuals => ({
  snapshot: { visuals: [], css: '' },
  texts: new Map(),
  pictures: new Map(),
  failed,
})

interface Drawn {
  readonly drawn: PrintVisual[]
  readonly texts: Map<string, VisualText>
  readonly names: PictureNames
}

/** Draws a few objects and takes them off the page again; returns the styles they need. */
async function drawGroup(
  stage: Document,
  group: readonly PlacedVisual[],
  { drawn, texts, names }: Drawn,
): Promise<string> {
  const roots: Root[] = []
  const boxes = new Map<string, HTMLElement>()
  try {
    for (const { frame, component } of group) {
      const box = stage.createElement('div')
      box.style.cssText = `position:relative;overflow:hidden;width:${frame.width}px;height:${frame.height}px`
      stage.body.appendChild(box)
      boxes.set(frame.visual.id, box)
      const root = createRoot(box)
      roots.push(root)
      root.render(createElement(component))
    }
    const frames = group.map(({ frame }) => frame)
    await pcPrintVisuals.settleVisualNodes(stage, frames)
    await picturesArrived(stage)
    await takePictures(stage, names)
    await chartsSettled(stage)
    const snapshot = pcPrintVisuals.snapshotPrintVisuals(stage, frames)
    for (const visual of snapshot.visuals) {
      const box = boxes.get(visual.id)
      const { kind } = frames.find((frame) => frame.visual.id === visual.id)?.visual ?? {}
      if (!box || box.querySelector('.xlsx-visual-unavailable, .xlsx-visual-loading')) continue
      if (kind === 'image') {
        drawn.push(visual)
        continue
      }
      try {
        const { picture, texts: seen } = await drawVisual(box, visual.widthPx, visual.heightPx)
        const name = names.give(() => Promise.resolve(picture))
        texts.set(name, { width: visual.widthPx, height: visual.heightPx, texts: seen })
        drawn.push({
          ...visual,
          html: `<img style="display:block;width:100%;height:100%" src="${name}">`,
        })
      } catch (reason) {
        console.warn('object left out of the PDF', reason)
      }
    }
    return snapshot.css
  } finally {
    for (const root of roots) root.unmount()
    for (const box of boxes.values()) box.remove()
  }
}

/** Waits until every picture's bytes are here and it knows its size. */
async function picturesArrived(stage: Document): Promise<void> {
  const deadline = Date.now() + SETTLE_MS
  const waiting = () =>
    stage.querySelector('.xlsx-visual-loading') !== null ||
    [...stage.images].some((image) => !image.complete)
  while (waiting() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

/** Waits until the charts stop changing: they lay their labels out again once they know their size. */
async function chartsSettled(stage: Document): Promise<void> {
  const charts = [...stage.querySelectorAll('.xlsx-chart')]
  const look = () => charts.map((chart) => chart.outerHTML).join('')
  const deadline = Date.now() + SETTLE_MS
  let before = ''
  for (let now = look(); now !== before && Date.now() < deadline; now = look()) {
    before = now
    await new Promise((resolve) => setTimeout(resolve, POLL_MS * 2))
  }
}

/** A picture file the PDF can take from the workbook as it is; the others are for the component. */
const PLAIN_PICTURE = /\.(png|jpe?g|gif|webp|bmp)$/i
/** One see-through pixel. */
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/**
 * Stand-ins for the pictures in the hidden pages. Those pages only tell where a picture goes; a
 * sheet of photos loaded there would be hundreds of megabytes. A stand-in is one pixel with a
 * number, and the picture itself is read when it goes into the PDF.
 */
class PictureNames {
  readonly sources = new Map<string, () => Promise<Blob>>()
  private readonly byPath = new Map<string, string>()

  give(source: () => Promise<Blob>): string {
    const name = `${PIXEL}#${this.sources.size}`
    this.sources.set(name, source)
    return name
  }

  /** The visual with a stand-in for its picture file; the same one wherever the file is used. */
  named(sessionId: string, visual: Visual): Visual {
    const { mediaPath } = visual
    if (visual.kind !== 'image' || visual.mediaDataUrl || !mediaPath) return visual
    if (!PLAIN_PICTURE.test(mediaPath)) return visual
    let name = this.byPath.get(mediaPath)
    if (!name) {
      name = this.give(async () => {
        const media = await window.desktopApi.readWorkbookMedia({ sessionId, visualId: visual.id })
        return blobOf(`data:${media.mediaType};base64,${media.base64}`)
      })
      this.byPath.set(mediaPath, name)
    }
    return { ...visual, mediaDataUrl: name }
  }
}

const blobOf = async (address: string) => (await fetch(address)).blob()

/** Stand-ins for the pictures the component read itself (metafiles, objects of other programs). */
async function takePictures(stage: Document, names: PictureNames): Promise<void> {
  for (const image of stage.images) {
    const src = image.getAttribute('src') ?? ''
    if (!src.startsWith('data:') || names.sources.has(src)) continue
    const picture = await blobOf(src)
    image.setAttribute(
      'src',
      names.give(() => Promise.resolve(picture)),
    )
  }
}
