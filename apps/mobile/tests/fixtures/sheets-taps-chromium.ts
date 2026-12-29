// The phone's Univer with the gesture layer and the reveal of mobileGrid.ts around it, for fingers.
// (mobileGrid.ts itself needs Vite's import.meta.glob, which esbuild lacks.)
import { DeviceInputEventType, IRenderManagerService } from '@univerjs/engine-render'
import { SheetsSelectionsService } from '@univerjs/sheets'
import {
  ISheetClipboardService,
  ISheetSelectionRenderService,
  SheetSkeletonManagerService,
} from '@univerjs/sheets-ui'
import { installNoOptionButtons } from '../../src/renderer/editors/sheets/grid/autoFillOptions'
import {
  createMobileUniver,
  installDesktopFormulaBar,
} from '../../src/renderer/editors/sheets/grid/createMobileUniver'
import { createDoubleTapEdit } from '../../src/renderer/editors/sheets/grid/doubleTapEdit'
import { installEditReveal } from '../../src/renderer/editors/sheets/grid/editReveal'
import { cellEditorInput } from '../../src/renderer/editors/sheets/grid/formulaInput'
import { cellAt, installGestureLayer } from '../../src/renderer/editors/sheets/grid/gestureLayer'
import { installKeyboardOnlyWhileEditing } from '../../src/renderer/editors/sheets/grid/keyboardHold'
import { isCellInSelection, selectCell } from '../../src/renderer/editors/sheets/grid/cellSelection'

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface SheetTapsPage {
  start(): Promise<void>
  /** Where a cell is on the page now. */
  box(row: number, column: number): Box
  cellUnder(x: number, y: number): string | null
  select(a1: string): void
  /** What is selected, and whether a frame is drawn there. */
  selected(): { a1: string | null; framed: boolean }
  /** First row and column, last row and column. After a drag Univer's facade names no range. */
  dragged(): number[] | null
  /** The cell being edited, or null. */
  editing(): string | null
  /** The box one types in. */
  typingBox(): Box | null
  close(save: boolean): Promise<void>
  /** Whether the input one types in has the focus, and lets the keyboard come. */
  input(): { focused: boolean; keyboard: boolean }
  /** How often an edit was asked for. */
  asked(): number
  refuse(on: boolean): void
  /** The cell our menu was opened for by a long press, and what was selected then; asking clears it. */
  menu(): { cell: string; selected: string } | null
  /** Fills cells from A1. */
  fill(rows: readonly (readonly (string | number)[])[]): void
  /** What cells hold. */
  values(a1: string): unknown[][]
  /** Copy or a paste, as the cell menu sends it. */
  command(id: string): Promise<boolean>
  /** What the phone's own clipboard holds; null: it cannot be read either. */
  clipboard(text: string | null): void
  /** How often there was nothing to paste. */
  nothing(): number
  /** Whether Univer's paste-options button is up. */
  pasteButton(): boolean
}

declare global {
  interface Window {
    sheetTaps: SheetTapsPage
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const letter = (column: number) => String.fromCharCode(65 + column)
let runtime: ReturnType<typeof createMobileUniver>
let element: HTMLElement
let refused = false
let asked = 0
let edited: string | null = null
let menu: { cell: string; selected: string } | null = null
let onPhone: string | null = ''
let nothing = 0

const workbook = () => runtime.univerAPI.getActiveWorkbook()!
const render = () =>
  runtime.univer.__getInjector().get(IRenderManagerService).getRenderById(workbook().getId())!

window.sheetTaps = {
  async start() {
    element = document.getElementById('grid')!
    runtime = createMobileUniver({
      container: element,
      darkMode: false,
      clipboard: {
        readText: async () => {
          if (onPhone === null) throw new Error('System clipboard is unavailable')
          return onPhone
        },
        rowsOf: (text) => text.split('\n').map((line) => line.split('\t')),
        onNothing: () => {
          nothing += 1
        },
      },
    })
    runtime.univerAPI.createWorkbook({
      id: 'wb',
      name: 'wb',
      sheetOrder: ['s'],
      sheets: {
        s: {
          id: 's',
          name: 'S',
          rowCount: 200,
          columnCount: 20,
          // B is as narrow as a column of numbers
          columnData: { 1: { w: 30 } },
          cellData: {},
        },
      },
    })
    installDesktopFormulaBar(runtime)
    installNoOptionButtons(runtime)
    const doubleTapEdit = createDoubleTapEdit(runtime)
    installGestureLayer(element, runtime, {
      isViewMode: () => refused,
      isCellEditing: () => edited !== null,
      onHeaderLongPress: () => undefined,
      onCellLongPress: (row, column, wasSelected) => {
        // selectCellForMenu of cellMenu.ts, which reaches Vite's import.meta.glob
        if (!wasSelected || !isCellInSelection(runtime, row, column)) {
          selectCell(runtime, row, column)
        }
        menu = {
          cell: `${letter(column)}${row + 1}`,
          selected: workbook().getActiveSheet().getActiveRange()?.getA1Notation() ?? '',
        }
      },
      onDoubleTap: () => doubleTapEdit.open(),
    })
    installEditReveal(runtime, element)
    const keyboard = installKeyboardOnlyWhileEditing(() => edited !== null)
    const api = runtime.univerAPI
    api.addEvent(api.Event.BeforeSheetEditStart, (params) => {
      if (doubleTapEdit.isUniversOwn(params.eventType)) {
        params.cancel = true
        return
      }
      asked += 1
      if (refused) params.cancel = true
    })
    api.addEvent(api.Event.SheetEditStarted, ({ row, column, eventType }) => {
      edited = `${letter(column)}${row + 1}`
      keyboard.editingStarted(eventType !== DeviceInputEventType.Keyboard)
    })
    api.addEvent(api.Event.SheetEditEnded, () => {
      edited = null
    })
    await wait(800)
  },
  box(row, column) {
    const canvas = render().engine.getCanvasElement().getBoundingClientRect()
    const { scene } = render()
    const skeleton = render().with(SheetSkeletonManagerService).getCurrentParam()!.skeleton
    const cell = skeleton.getCellWithCoordByIndex(row, column)
    const main = scene.getViewport('viewMain')!
    return {
      x: canvas.x + cell.startX - main.viewportScrollX,
      y: canvas.y + cell.startY - main.viewportScrollY,
      width: cell.endX - cell.startX,
      height: cell.endY - cell.startY,
    }
  },
  cellUnder(x, y) {
    const cell = cellAt(runtime, x, y)
    return cell && `${letter(cell.column)}${cell.row + 1}`
  },
  select: (a1) => void workbook().getActiveSheet().getRange(a1).activate(),
  selected() {
    const range = workbook().getActiveSheet().getActiveRange()
    const [frame, ...more] = render().with(ISheetSelectionRenderService).getSelectionControls()
    return {
      a1: range?.getA1Notation() ?? null,
      framed:
        more.length === 0 &&
        frame !== undefined &&
        frame.model.startRow === range?.getRow() &&
        frame.model.startColumn === range.getColumn(),
    }
  },
  dragged() {
    const service = runtime.univer.__getInjector().get(SheetsSelectionsService)
    const range = service.getCurrentLastSelection()?.range
    return range ? [range.startRow, range.startColumn, range.endRow, range.endColumn] : null
  },
  editing: () => edited,
  typingBox() {
    // Univer's EditorContainer; its own class names are all it has
    const box = element
      .querySelector('.univer-absolute.univer-z-10.univer-flex')
      ?.getBoundingClientRect()
    return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
  },
  async close(save) {
    await workbook().endEditingAsync(save)
    await wait(80)
  },
  input() {
    const input = cellEditorInput()
    return {
      focused: input !== null && document.activeElement === input,
      keyboard: input?.getAttribute('inputmode') !== 'none',
    }
  },
  asked: () => asked,
  refuse(on) {
    refused = on
  },
  menu() {
    const opened = menu
    menu = null
    return opened
  },
  fill(rows) {
    workbook()
      .getActiveSheet()
      .getRange(0, 0, rows.length, rows[0]!.length)
      .setValues(rows.map((row) => [...row]))
  },
  values: (a1) => workbook().getActiveSheet().getRange(a1).getValues(),
  command: async (id) => (await runtime.univerAPI.executeCommand(id, {})) === true,
  clipboard(text) {
    onPhone = text
  },
  nothing: () => nothing,
  pasteButton: () =>
    runtime.univer.__getInjector().get(ISheetClipboardService).getPasteMenuVisible(),
}
