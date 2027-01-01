// The phone's Univer with what paints its sheet (mobileGrid.ts needs Vite's import.meta.glob, which
// esbuild lacks): scrolling at a zoom, and the dark theme's colours, read back from the canvas.
import { ThemeService, type ICellData } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SheetSkeletonManagerService } from '@univerjs/sheets-ui'
import { installRtlGridMirror } from '../../../sheets/src/renderer/rtl-grid-mirror'
import { installStylesCacheReuse } from '../../../sheets/src/renderer/styles-cache-reuse'
import '../../../../packages/ui/src/tokens.css'
import '../../src/renderer/styles/m-tokens.css'
import '../../src/renderer/editors/sheets/grid/grid.css'
import { installConditionalFormatPaint } from '../../src/renderer/editors/sheets/grid/conditionalFormatPaint'
import {
  createMobileUniver,
  installDesktopFormulaBar,
} from '../../src/renderer/editors/sheets/grid/createMobileUniver'
import { installDarkCellContrast } from '../../src/renderer/editors/sheets/grid/darkCellContrast'
import { installScrollCacheAlign } from '../../src/renderer/editors/sheets/grid/scrollCacheAlign'

export interface SheetPaintOptions {
  readonly dark?: boolean
  /** Rows and columns held in place. */
  readonly freeze?: readonly [rows: number, columns: number]
  readonly rightToLeft?: boolean
  /** Cells in place of the numbers, by row. */
  readonly cells?: readonly (readonly object[])[]
  /** Without the fixes, to see what they are for. */
  readonly bare?: boolean
}

export interface SheetPaintPage {
  start(options: SheetPaintOptions): Promise<void>
  /** Scrolls in small uneven steps and compares the picture with one drawn afresh. */
  scrollAt(
    zoom: number,
    step: readonly [x: number, y: number],
  ): Promise<{ readonly moved: number; readonly changed: number; readonly where: number[] }>
  setDark(dark: boolean): Promise<void>
  /** The colours painted in a cell, the most frequent first. */
  colors(row: number, column: number): string[]
  /** The colours on the line between a cell and the one below it. */
  lineBelow(row: number, column: number): string[]
  /** The colours in the box a cell is edited in. */
  edit(row: number, column: number): Promise<string[]>
  /** The colours behind the text of the formula bar, as shares of its canvas. */
  formulaBar(): { readonly x: number; readonly y: number; readonly blend: string } | null
  /** Opens a cell's editor; the test types into it. */
  openEditor(a1: string): Promise<void>
  closeEditor(): Promise<void>
  insertRowBelow(row: number): void
  /** What copying a range puts on the clipboard. */
  copied(a1: string): string
  /** A conditional format that fills the range's cells. */
  fillByRule(a1: string, color: string): Promise<void>
  /** Every cell with its own style, as the workbook keeps them. */
  kept(): unknown[]
}

declare global {
  interface Window {
    sheetPaint: SheetPaintPage
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
/** Until the sheet is painted, however slow the machine: Univer paints in animation frames too. */
const painted = async () => {
  for (let i = 0; i < 6; i += 1) await frame()
}
let runtime: ReturnType<typeof createMobileUniver>

const workbook = () => runtime.univerAPI.getActiveWorkbook()!
const render = () =>
  runtime.univer.__getInjector().get(IRenderManagerService).getRenderById(workbook().getId())!
const canvas = () => render().engine.getCanvasElement()
const main = () => render().scene.getViewport('viewMain')!
/** The sheet's picture on white, so that a nearly transparent edge counts for as little as it shows. */
function pixels() {
  const { width, height } = canvas()
  const copy = document.createElement('canvas')
  copy.width = width
  copy.height = height
  const context = copy.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(canvas(), 0, 0)
  return context.getImageData(0, 0, width, height).data
}

function countColors(source: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const { data } = source.getContext('2d')!.getImageData(x, y, w, h)
  const counts = new Map<string, number>()
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    const color =
      alpha === 0
        ? 'page'
        : `#${[data[i]!, data[i + 1]!, data[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`
    counts.set(color, (counts.get(color) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([color]) => color)
}

function cellBox(row: number, column: number) {
  const { skeleton } = render().with(SheetSkeletonManagerService).getCurrentParam()!
  const cell = skeleton.getCellWithCoordByIndex(row, column)
  const ratio = devicePixelRatio
  return {
    left: Math.round((cell.startX - main().viewportScrollX) * ratio),
    top: Math.round((cell.startY - main().viewportScrollY) * ratio),
    right: Math.round((cell.endX - main().viewportScrollX) * ratio),
    bottom: Math.round((cell.endY - main().viewportScrollY) * ratio),
  }
}

async function paintAfresh() {
  render().mainComponent!.makeDirty(true)
  ;(render().mainComponent as unknown as { makeForceDirty(on: boolean): void }).makeForceDirty(true)
  render().scene.makeDirty(true)
  await painted()
}

window.sheetPaint = {
  async start(options) {
    document.documentElement.dataset.theme = options.dark ? 'dark' : 'light'
    installStylesCacheReuse()
    installRtlGridMirror()
    if (!options.bare) installScrollCacheAlign()
    const grid = document.getElementById('grid')!
    grid.className = 'm-sheets-grid-host'
    runtime = createMobileUniver({ container: grid, darkMode: options.dark ?? false })
    const border = { s: 1, cl: { rgb: '#000000' } }
    const cellData: Record<number, Record<number, object>> = {}
    for (let row = 0; row < 300; row += 1) {
      cellData[row] = {}
      for (let column = 0; column < 30; column += 1) {
        const given = options.cells?.[row]?.[column]
        if (given) cellData[row]![column] = given
        else if (!options.cells) {
          cellData[row]![column] = {
            v: column % 3 ? row * 37 + column * 1.5 : `항목 ${row}-${column}`,
            s: { bd: { b: border, r: border } },
          }
        }
      }
    }
    const [frozenRows, frozenColumns] = options.freeze ?? [0, 0]
    runtime.univerAPI.createWorkbook({
      id: 'wb',
      name: 'wb',
      sheetOrder: ['s'],
      sheets: {
        s: {
          id: 's',
          name: 'S',
          rowCount: 300,
          columnCount: 30,
          cellData,
          ...(options.rightToLeft ? { rightToLeft: 1 } : {}),
          ...(options.freeze
            ? {
                freeze: {
                  xSplit: frozenColumns,
                  ySplit: frozenRows,
                  startRow: frozenRows || -1,
                  startColumn: frozenColumns || -1,
                },
              }
            : {}),
        },
      },
    })
    installDesktopFormulaBar(runtime)
    installConditionalFormatPaint(runtime)
    if (!options.bare) installDarkCellContrast(runtime)
    await wait(700)
  },
  async scrollAt(zoom, [stepX, stepY]) {
    workbook().getActiveSheet().zoom(zoom)
    await painted()
    const from = [main().viewportScrollX, main().viewportScrollY] as const
    for (let i = 0; i < 40; i += 1) {
      const uneven = 1 + (i % 5) * 0.21
      main().scrollByViewportDeltaVal({
        viewportScrollX: (stepX * uneven) / zoom,
        viewportScrollY: (stepY * uneven) / zoom,
      })
      await frame()
    }
    await painted()
    const moved = Math.hypot(main().viewportScrollX - from[0], main().viewportScrollY - from[1])
    const scrolled = pixels()
    await paintAfresh()
    const fresh = pixels()
    let changed = 0
    const where = [Infinity, Infinity, -1, -1]
    for (let i = 0; i < fresh.length; i += 4) {
      const off = Math.max(
        ...[0, 1, 2].map((channel) => Math.abs(fresh[i + channel]! - scrolled[i + channel]!)),
      )
      if (off <= 16) continue
      changed += 1
      const x = (i / 4) % canvas().width
      const y = Math.floor(i / 4 / canvas().width)
      where[0] = Math.min(where[0]!, x)
      where[1] = Math.min(where[1]!, y)
      where[2] = Math.max(where[2]!, x)
      where[3] = Math.max(where[3]!, y)
    }
    return { moved, changed: (400 * changed) / fresh.length, where }
  },
  async setDark(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    runtime.univer.__getInjector().get(ThemeService).setDarkMode(dark)
    await wait(200)
  },
  colors(row, column) {
    const { left, top, right, bottom } = cellBox(row, column)
    return countColors(canvas(), left + 3, top + 3, right - left - 6, bottom - top - 6)
  },
  lineBelow(row, column) {
    const { left, right, bottom } = cellBox(row, column)
    return countColors(canvas(), left + 3, bottom - 2, right - left - 6, 4)
  },
  async edit(row, column) {
    workbook().getActiveSheet().getRange(row, column).activate()
    await workbook().startEditing()
    await wait(300)
    const box = document.querySelector('.univer-absolute.univer-z-10.univer-flex canvas')
    const source = box as HTMLCanvasElement
    const colors = countColors(source, 4, 4, source.width - 8, source.height - 8)
    await workbook().endEditingAsync(false)
    await wait(100)
    return colors
  },
  formulaBar() {
    const bar = document.querySelector('[data-u-comp="formula-bar"] canvas')
    if (!bar) return null
    const { right, bottom } = bar.getBoundingClientRect()
    return { x: right - 4, y: bottom - 4, blend: getComputedStyle(bar).mixBlendMode }
  },
  async openEditor(a1) {
    workbook().getActiveSheet().getRange(a1).activate()
    await workbook().startEditing()
    await wait(300)
  },
  async closeEditor() {
    await workbook().endEditingAsync(true)
    await wait(200)
  },
  insertRowBelow: (row) => void workbook().getActiveSheet().insertRowAfter(row),
  // without the number Univer gives each copy
  copied: (a1) =>
    workbook()
      .getActiveSheet()
      .getRange(a1)
      .generateHTML()
      .replace(/ data-copy-id="[^"]*"/, ''),
  async fillByRule(a1, color) {
    const sheet = workbook().getActiveSheet()
    sheet.addConditionalFormattingRule(
      sheet
        .newConditionalFormattingRule()
        .whenCellNotEmpty()
        .setBackground(color)
        .setRanges([sheet.getRange(a1).getRange()])
        .build(),
    )
    await wait(200)
  },
  kept() {
    const { styles, sheets } = workbook().save()
    return Object.entries(sheets.s!.cellData!).flatMap(([row, cells]) =>
      Object.entries(cells as Record<string, ICellData>).map(([column, cell]) => ({
        at: `${row},${column}`,
        value: cell.v,
        style: typeof cell.s === 'string' ? styles[cell.s] : cell.s,
        runs: cell.p?.body?.textRuns,
        text: cell.p?.body?.dataStream,
      })),
    )
  },
}
