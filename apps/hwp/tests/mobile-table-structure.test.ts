import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import init, { HwpDocument } from '@rhwp/core'
import { hancomCommands, nestedTableCommand, tableCommands } from '../studio-plugin/hancom-keys.mjs'
import {
  MOBILE_TABLE_STATE_EVENT,
  createMobileTableStructure,
  readMobileTableState,
} from '../studio-plugin/mobile-table-structure.mjs'
import { blockRange } from '../studio-plugin/table-grid.mjs'
import { type Bridge, type Cell, bridgeOf } from './table-editor'

const require = createRequire(import.meta.url)
const FIXTURES = join(import.meta.dirname, 'fixtures')
const BLANK_HWP = join(import.meta.dirname, '../src/renderer/assets/blank.hwp')
const CORE_MANIFEST = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../vendor/rhwp-core/package.json'), 'utf8'),
)
const STUDIO_TABLE_COMMANDS = join(
  import.meta.dirname,
  '..',
  'node_modules',
  '.cache',
  'rhwp-studio',
  CORE_MANIFEST.rhwp.tag,
  'rhwp-studio',
  'src',
  'command',
  'commands',
  'table.ts',
)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

interface CellPathEntry {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}

interface CursorPos {
  sectionIndex: number
  paragraphIndex: number
  charOffset: number
  parentParaIndex?: number
  controlIndex?: number
  cellIndex?: number
  cellParaIndex?: number
  cellPath?: CellPathEntry[]
  isTextBox?: boolean
}

function parseJsonResult<T>(value: unknown): T {
  return typeof value === 'string' ? (JSON.parse(value) as T) : (value as T)
}

/** The studio's bridge over a real `@rhwp/core` document, which undoing here replaces. */
function createRealBridge(doc: HwpDocument) {
  let active = doc
  let engine = bridgeOf(doc)
  const own = {
    get doc() {
      return active
    },
    swapDoc(next: HwpDocument) {
      active = next
      engine = bridgeOf(next)
    },
    // the studio-table-delete-at patch
    deleteTableAt(ref: { sec: number; ppi: number; ci: number; cellPath?: CellPathEntry[] }) {
      const path = ref.cellPath ?? []
      if (path.length < 2) return engine.deleteTableControl(ref.sec, ref.ppi, ref.ci)
      const { controlIndex } = path[path.length - 1]
      return engine.deleteCellTableControlByPath(ref.sec, ref.ppi, path.slice(0, -1), controlIndex)
    },
  }
  return new Proxy(own, {
    get: (target, name) => (name in target ? Reflect.get(target, name) : engine[String(name)]),
  }) as typeof own & Bridge
}

/**
 * Test-local studio harness over a real `@rhwp/core` HwpDocument. Its dispatcher records every
 * dispatched command ID and runs the app's own table commands as the PC editor does; only
 * table:delete, which stays the studio's, has a stand-in here (the studio's command module
 * imports browser dialogs and cannot be loaded in Node).
 */
function createStudioHarness(doc: HwpDocument, initialPos: CursorPos) {
  const bridge = createRealBridge(doc)
  const dispatchedCommands: string[] = []
  let pos: CursorPos = { ...initialPos }
  let inCellSelection = false
  let cellPhase = 1
  let cellAnchor: { row: number; col: number } | null = null
  let cellFocus: { row: number; col: number } | null = null
  let cellTableCtx: {
    sec: number
    ppi: number
    ci: number
    rowCount: number
    colCount: number
    cellPath?: CellPathEntry[]
  } | null = null
  const excludedCells = new Set<string>()
  const undoStack: Array<{ hwpx: Uint8Array; pos: CursorPos }> = []
  let formMode = false
  let headerFooter = false
  let footnote = false

  const cursor = {
    wasm: bridge,
    getPosition: () => pos,
    isInCell: () => pos.parentParaIndex !== undefined && pos.cellIndex !== undefined,
    isInTextBox: () => pos.isTextBox === true,
    isInHeaderFooter: () => headerFooter,
    isInFootnote: () => footnote,
    isInCellSelectionMode: () => inCellSelection,
    isInTableObjectSelection: () => false,
    getSelectedTableRef: () => null,
    getCellTableContext: () => {
      if (cellTableCtx) return cellTableCtx
      if (pos.parentParaIndex === undefined || pos.controlIndex === undefined) return null
      return {
        sec: pos.sectionIndex,
        ppi: pos.parentParaIndex,
        ci: pos.controlIndex,
        cellPath: pos.cellPath,
      }
    },
    // the studio-cell-block-range patch
    getSelectedCellRange: () => {
      if (!inCellSelection || !cellAnchor || !cellFocus || !cellTableCtx) return null
      const { sec, ppi, ci, cellPath } = cellTableCtx
      const path = cellPath?.length
        ? cellPath
        : [{ controlIndex: ci, cellIndex: 0, cellParaIndex: 0 }]
      const { cellCount } = bridge.getTableDimensionsByPath(sec, ppi, path)
      const cells = Array.from({ length: cellCount }, (_, cellIndex) =>
        bridge.getCellInfoByPath(
          sec,
          ppi,
          path.map((step, i) => (i === path.length - 1 ? { ...step, cellIndex } : step)),
        ),
      )
      return blockRange(cells as Cell[], cellAnchor, cellFocus)
    },
    getExcludedCells: () => excludedCells,
    enterCellSelectionMode: () => {
      if (!cursor.isInCell() || (cursor.isInTextBox() && (pos.cellPath?.length ?? 0) < 2))
        return false
      const path = pos.cellPath
      const info =
        path && path.length > 0
          ? bridge.getCellInfoByPath(pos.sectionIndex, pos.parentParaIndex!, JSON.stringify(path))
          : bridge.getCellInfo(
              pos.sectionIndex,
              pos.parentParaIndex!,
              pos.controlIndex!,
              pos.cellIndex!,
            )
      const dims =
        path && path.length > 0
          ? bridge.getTableDimensionsByPath(
              pos.sectionIndex,
              pos.parentParaIndex!,
              JSON.stringify(path),
            )
          : bridge.getTableDimensions(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!)
      cellAnchor = { row: info.row, col: info.col }
      cellFocus = { row: info.row, col: info.col }
      cellTableCtx = {
        sec: pos.sectionIndex,
        ppi: pos.parentParaIndex!,
        ci: pos.controlIndex!,
        rowCount: dims.rowCount,
        colCount: dims.colCount,
        cellPath: pos.cellPath,
      }
      inCellSelection = true
      cellPhase = 1
      excludedCells.clear()
      return true
    },
    advanceCellSelectionPhase: () => {
      if (!inCellSelection || !cellTableCtx) return
      if (cellPhase === 1) cellPhase = 2
      else if (cellPhase === 2) {
        cellPhase = 3
        cellAnchor = { row: 0, col: 0 }
        cellFocus = { row: cellTableCtx.rowCount - 1, col: cellTableCtx.colCount - 1 }
      }
    },
    setCellSelectionAnchor: (row: number, col: number) => {
      if (!inCellSelection || !cellTableCtx) return
      const r = Math.max(0, Math.min(cellTableCtx.rowCount - 1, row))
      const c = Math.max(0, Math.min(cellTableCtx.colCount - 1, col))
      cellAnchor = { row: r, col: c }
      cellFocus = { row: r, col: c }
      excludedCells.clear()
    },
    setCellSelectionFocus: (row: number, col: number) => {
      if (!inCellSelection || !cellTableCtx) return
      const r = Math.max(0, Math.min(cellTableCtx.rowCount - 1, row))
      const c = Math.max(0, Math.min(cellTableCtx.colCount - 1, col))
      cellFocus = { row: r, col: c }
      excludedCells.clear()
    },
    exitCellSelectionMode: () => {
      inCellSelection = false
      cellPhase = 1
      cellAnchor = null
      cellFocus = null
      cellTableCtx = null
      excludedCells.clear()
    },
    captureCellSelection: () =>
      inCellSelection && cellAnchor && cellFocus && cellTableCtx
        ? { ...cellTableCtx, anchor: { ...cellAnchor }, focus: { ...cellFocus }, phase: cellPhase }
        : null,
    restoreCellSelection: (state: { anchor: typeof cellAnchor; focus: typeof cellFocus }) => {
      cellAnchor = state.anchor
      cellFocus = state.focus
      return true
    },
  }

  const updateCellSelection = vi.fn()
  const updateCaret = vi.fn()
  const cellSelectionClear = vi.fn()
  const blur = vi.fn()

  const own = new Map<string, { execute(services: unknown): unknown }>(
    hancomCommands('en', { showToast: vi.fn() }).map((command: { id: string }) => [
      command.id,
      command,
    ]),
  )
  const runCommand = (id: string, svc: typeof services): boolean => {
    const wrapped = nestedTableCommand(id, svc)
    if (wrapped === false) return false
    const target = wrapped ?? svc
    const command = own.get(id)
    if (command) {
      command.execute(target)
      return true
    }
    const ih2 = target.getInputHandler()
    switch (id) {
      case 'table:delete': {
        const at = ih2.getCursorPosition()
        if ((at.cellPath?.length ?? 0) > 1) {
          const outer = at.cellPath!.slice(0, -1)
          const cell = outer[outer.length - 1]
          ih2.executeOperation({
            kind: 'snapshot',
            operationType: 'deleteTable',
            operation: (w: typeof bridge) => {
              w.deleteTableAt({
                sec: at.sectionIndex,
                ppi: at.parentParaIndex!,
                ci: at.controlIndex!,
                cellPath: at.cellPath,
              })
              return {
                sectionIndex: at.sectionIndex,
                paragraphIndex: cell.cellParaIndex,
                charOffset: 0,
                parentParaIndex: at.parentParaIndex,
                controlIndex: outer[0].controlIndex,
                cellIndex: cell.cellIndex,
                cellParaIndex: cell.cellParaIndex,
                cellPath: outer,
                isTextBox: at.isTextBox && outer.length === 1 ? true : undefined,
              }
            },
          })
          return true
        }
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'deleteTable',
          operation: (w: typeof bridge) => {
            w.deleteTableControl(at.sectionIndex, at.parentParaIndex!, at.controlIndex!)
            return {
              sectionIndex: at.sectionIndex,
              paragraphIndex: at.parentParaIndex!,
              charOffset: 0,
            }
          },
        })
        return true
      }
      default:
        return false
    }
  }

  const ih = {
    cursor,
    wasm: bridge,
    textarea: { blur },
    container: {
      querySelector: () => ({
        clientWidth: 600,
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
      }),
    },
    virtualScroll: {
      getPageOffset: (page = 0) => page * 1000,
      getPageLeftResolved: () => 0,
    },
    viewportManager: { getZoom: () => 1 },
    pagePointFromClientPoint: (x: number, y: number) => ({ pageIdx: 0, pageX: x, pageY: y }),
    cellSelectionRenderer: { clear: cellSelectionClear },
    isFormMode: () => formMode,
    getCursorPosition: () => pos,
    getSelectedTableRef: () => null,
    getSelectedCellRange: () => cursor.getSelectedCellRange(),
    getCellTableContext: () => cursor.getCellTableContext(),
    isInCellSelectionMode: () => cursor.isInCellSelectionMode(),
    exitCellSelectionMode: () => {
      cursor.exitCellSelectionMode()
      cellSelectionClear()
    },
    updateCellSelection,
    updateCaret,
    executeOperation: (desc: { operation: (w: typeof bridge) => CursorPos | null }) => {
      const beforeBytes = bridge.doc.exportHwpx()
      const beforePos = { ...pos }
      try {
        const nextPos = desc.operation(bridge)
        if (nextPos === null) return
        undoStack.push({ hwpx: beforeBytes, pos: beforePos })
        pos = { ...nextPos }
      } catch (err) {
        bridge.swapDoc(new HwpDocument(beforeBytes))
        pos = beforePos
        throw err
      }
    },
    dispatcher: {
      dispatch: (id: string) => {
        dispatchedCommands.push(id)
        return runCommand(id, services)
      },
      isEnabled: () => true,
    },
  }

  const services = {
    wasm: bridge,
    getInputHandler: () => ih,
  }

  return {
    bridge,
    ih,
    services,
    dispatchedCommands,
    setPos(next: CursorPos) {
      pos = { ...next }
    },
    setFlags(flags: { formMode?: boolean; headerFooter?: boolean; footnote?: boolean }) {
      if (flags.formMode !== undefined) formMode = flags.formMode
      if (flags.headerFooter !== undefined) headerFooter = flags.headerFooter
      if (flags.footnote !== undefined) footnote = flags.footnote
    },
    undo() {
      const snap = undoStack.pop()
      if (!snap) return false
      bridge.swapDoc(new HwpDocument(snap.hwpx))
      pos = snap.pos
      cursor.exitCellSelectionMode()
      return true
    },
    undoCount: () => undoStack.length,
    blur,
    updateCellSelection,
    updateCaret,
  }
}

function makeDocWithTable(rows = 3, cols = 3): { bytes: Uint8Array; pos: CursorPos } {
  const doc = new HwpDocument(readFileSync(BLANK_HWP))
  const created = parseJsonResult<{ ok: boolean; paraIdx: number; controlIdx: number }>(
    doc.createTable(0, 0, 0, rows, cols),
  )
  expect(created.ok).toBe(true)
  const bytes = doc.exportHwpx()
  doc.free()
  return {
    bytes,
    pos: {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: created.paraIdx,
      controlIndex: created.controlIdx,
      cellIndex: 0,
      cellParaIndex: 0,
      cellPath: [{ controlIndex: created.controlIdx, cellIndex: 0, cellParaIndex: 0 }],
    },
  }
}

async function sectionXml(hwpx: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(hwpx)
  const xml = await zip.file('Contents/section0.xml')?.async('string')
  expect(xml).toBeTruthy()
  return xml!
}

describe('a new table from the phone', () => {
  const BODY: CursorPos = { sectionIndex: 0, paragraphIndex: 0, charOffset: 2 }
  const withText = () => {
    const doc = new HwpDocument(readFileSync(BLANK_HWP))
    doc.insertText(0, 0, 0, '가나다')
    return createStudioHarness(doc, BODY)
  }
  const run = createMobileTableStructure()
  const ask = { action: 'createTable', rows: 4, cols: 3 }

  it('has the rows and columns asked for, and the caret in its first cell', () => {
    const studio = withText()
    const result = run(studio.services, ask)
    expect(result).toMatchObject({
      ok: true,
      state: { rowCount: 4, colCount: 3, row: 0, col: 0, isNested: false },
    })
    expect(studio.undoCount()).toBe(1)
    studio.undo()
    studio.setPos(BODY)
    expect(readMobileTableState(studio.services)).toBeNull()
  })

  it('goes into the cell the caret is in', () => {
    const { bytes, pos } = makeDocWithTable(2, 2)
    const studio = createStudioHarness(new HwpDocument(bytes), pos)
    expect(run(studio.services, ask)).toMatchObject({
      ok: true,
      state: { rowCount: 4, colCount: 3, isNested: true },
    })
  })

  it.each([{ headerFooter: true }, { footnote: true }, { formMode: true }])(
    'is refused with a code where none can go (%o), and the phone says it',
    (flags) => {
      const showToast = vi.fn()
      hancomCommands('en', { showToast })
      const studio = withText()
      studio.setFlags(flags)
      expect(run(studio.services, ask)).toEqual({
        ok: false,
        reason: 'no_table_place',
        state: null,
      })
      expect(studio.undoCount()).toBe(0)
      expect(showToast).not.toHaveBeenCalled()
    },
  )
})

describe('equal sizes that cannot be made', () => {
  it('are told on a PC, and handed to the phone with a code instead', () => {
    const showToast = vi.fn()
    hancomCommands('en', { showToast })

    const makeServices = () => {
      const excluded = new Set(['0,1'])
      const ih = {
        cursor: {
          isInCellSelectionMode: () => true,
          getCellTableContext: () => ({ sec: 0, ppi: 0, ci: 0 }),
          getSelectedCellRange: () => ({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 }),
          getExcludedCells: () => excluded,
        },
        getCursorPosition: () => ({
          sectionIndex: 0,
          parentParaIndex: 0,
          controlIndex: 0,
          cellIndex: 0,
        }),
        wasm: {
          getTableDimensions: () => ({ rowCount: 2, colCount: 2, cellCount: 4 }),
          getCellInfo: (_s: number, _p: number, _c: number, i: number) => ({
            row: Math.floor(i / 2),
            col: i % 2,
            rowSpan: 1,
            colSpan: 1,
          }),
          getCellProperties: () => ({ width: 5000, height: 1200 }),
          getTableCellBboxes: () => [],
        },
      }
      return { wasm: ih.wasm, getInputHandler: () => ih }
    }

    expect(tableCommands.equalize(makeServices(), 'col')).toBe(false)
    expect(showToast).toHaveBeenCalledTimes(1)
    expect(showToast.mock.calls[0][0]).toEqual({
      message: expect.stringContaining('leaves cells out'),
    })

    showToast.mockClear()
    const refuse = vi.fn()
    expect(tableCommands.equalize(makeServices(), 'col', refuse)).toBe(false)
    expect(showToast).not.toHaveBeenCalled()
    expect(refuse).toHaveBeenCalledWith(
      'non_rectangular',
      expect.stringContaining('빼낸 칸'),
      expect.stringContaining('leaves cells out'),
    )
  })
})

describe('mobile-table-structure state reading and guards', () => {
  it('returns null outside table, inside a text box itself, in header/footer/footnote, or in form mode', () => {
    const { bytes, pos } = makeDocWithTable(2, 2)
    const doc = new HwpDocument(bytes)
    const h = createStudioHarness(doc, pos)

    expect(readMobileTableState(h.services)).toMatchObject({
      inTable: true,
      row: 0,
      col: 0,
      rowCount: 2,
      colCount: 2,
      isMergedCell: false,
      inCellSelectionMode: false,
      hasMultiCellSelection: false,
      isNested: false,
    })

    // Form mode hides table structure tools
    h.setFlags({ formMode: true })
    expect(readMobileTableState(h.services)).toBeNull()
    h.setFlags({ formMode: false })

    // Header/footer and footnote return null
    h.setFlags({ headerFooter: true })
    expect(readMobileTableState(h.services)).toBeNull()
    h.setFlags({ headerFooter: false, footnote: true })
    expect(readMobileTableState(h.services)).toBeNull()
    h.setFlags({ footnote: false })

    // Body position (outside table) returns null
    h.setPos({ sectionIndex: 0, paragraphIndex: 0, charOffset: 0 })
    expect(readMobileTableState(h.services)).toBeNull()

    // Text box itself (depth 1 with isTextBox) is NOT a table
    h.setPos({
      ...pos,
      isTextBox: true,
      cellPath: [{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }],
    })
    expect(readMobileTableState(h.services)).toBeNull()

    doc.free()
  })

  it('supports touch cell selection enter, scope shortcuts, tap/drag extension, and exit', () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const doc = new HwpDocument(bytes)
    const h = createStudioHarness(doc, pos)
    const run = createMobileTableStructure()

    const entered = run(h.services, { action: 'enterCellSelect' })
    expect(entered.ok).toBe(true)
    expect(entered.state?.inCellSelectionMode).toBe(true)
    expect(entered.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 0,
      endCol: 0,
    })
    expect(entered.state?.hasMultiCellSelection).toBe(false)
    expect(h.blur).toHaveBeenCalled()

    const rowSel = run(h.services, { action: 'selectScope', scope: 'row' })
    expect(rowSel.ok).toBe(true)
    expect(rowSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 0,
      endCol: 2,
    })
    expect(rowSel.state?.hasMultiCellSelection).toBe(true)

    const colSel = run(h.services, { action: 'selectScope', scope: 'col' })
    expect(colSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 0,
    })

    const tableSel = run(h.services, { action: 'selectScope', scope: 'table' })
    expect(tableSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 2,
    })

    const cellSel = run(h.services, { action: 'selectScope', scope: 'cell' })
    expect(cellSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 0,
      endCol: 0,
    })

    // Tap/drag onto cell (1,2) using real layout bbox coordinates
    const bboxes = h.bridge.getTableCellBboxes(0, pos.parentParaIndex!, pos.controlIndex!)
    const targetBox = bboxes.find((b) => b.row === 1 && b.col === 2)
    expect(targetBox).toBeDefined()
    const tapped = run(h.services, {
      action: 'extendCellAt',
      edge: 'tap',
      x: targetBox!.x + targetBox!.w / 2,
      y: targetBox!.y + targetBox!.h / 2,
    })
    expect(tapped.ok).toBe(true)
    expect(tapped.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 1,
      endCol: 2,
    })
    expect(tapped.state?.selectionBounds).not.toBeNull()

    const exited = run(h.services, { action: 'exitCellSelect' })
    expect(exited.ok).toBe(true)
    expect(exited.state?.inCellSelectionMode).toBe(false)
    expect(exited.state?.selectionBounds).toBeNull()

    expect(MOBILE_TABLE_STATE_EVENT).toBe('ieum:mobile-table-state')
    doc.free()
  })
})

describe('mobile table structure: command routing and parity with the PC commands', () => {
  it.skipIf(!existsSync(STUDIO_TABLE_COMMANDS))(
    'dispatches only command IDs that exist in the pinned rhwp-studio table command registry',
    () => {
      const tableCommandsSource = readFileSync(STUDIO_TABLE_COMMANDS, 'utf8')
      const expectedIds = [
        'table:insert-row-above',
        'table:insert-row-below',
        'table:insert-col-left',
        'table:insert-col-right',
        'table:delete-row',
        'table:delete-col',
        'table:cell-merge',
        'table:delete',
      ]
      for (const id of expectedIds) {
        expect(tableCommandsSource).toContain(`id: '${id}'`)
      }
    },
  )

  it('routes to PC command IDs and leaves what the PC commands leave on row/col insert & delete, merge, split, equalize, undo, and deleteTable', async () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const ppi = pos.parentParaIndex!
    const ci = pos.controlIndex!
    const pc = createStudioHarness(new HwpDocument(bytes), pos)
    const mob = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()
    const expectSame = async () =>
      expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
        await sectionXml(pc.bridge.doc.exportHwpx()),
      )

    // 1. Insert row above
    expect(tableCommands.insertLines(pc.services, 'row', true)).toBe(true)
    expect(run(mob.services, { action: 'insertRowAbove' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-row-above')
    await expectSame()

    // 2. Merge cells (1,0)-(1,1)
    run(pc.services, { action: 'enterCellSelect' })
    run(mob.services, { action: 'enterCellSelect' })
    for (const { ih } of [pc, mob]) {
      ih.cursor.setCellSelectionAnchor(1, 0)
      ih.cursor.setCellSelectionFocus(1, 1)
    }
    expect(tableCommands.mergeSelected(pc.services)).toBe(true)
    expect(run(mob.services, { action: 'mergeCells' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:cell-merge')
    await expectSame()

    // 3. Insert row below the merged cell
    expect(tableCommands.insertLines(pc.services, 'row', false)).toBe(true)
    expect(run(mob.services, { action: 'insertRowBelow' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-row-below')
    await expectSame()

    // 4. Insert column left and right
    expect(tableCommands.insertLines(pc.services, 'col', true)).toBe(true)
    expect(run(mob.services, { action: 'insertColLeft' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-col-left')
    expect(tableCommands.insertLines(pc.services, 'col', false)).toBe(true)
    expect(run(mob.services, { action: 'insertColRight' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-col-right')
    await expectSame()

    // 5. Equalize column widths and row heights, the caret's own made larger first
    for (const { services } of [pc, mob]) {
      expect(tableCommands.resizeSelected(services, 'right')).toBe(true)
      expect(tableCommands.resizeSelected(services, 'down')).toBe(true)
    }
    expect(tableCommands.equalize(pc.services, 'col')).toBe(true)
    expect(run(mob.services, { action: 'equalWidth' }).ok).toBe(true)
    await expectSame()
    expect(tableCommands.equalize(pc.services, 'row')).toBe(true)
    expect(run(mob.services, { action: 'equalHeight' }).ok).toBe(true)
    await expectSame()

    // 6. Split current cell into 2 rows x 2 cols
    const pieces = { rows: 2, cols: 2, equalHeight: true, mergeFirst: false }
    expect(tableCommands.splitSelected(pc.services, pieces)).toBe(true)
    expect(run(mob.services, { action: 'splitCells', ...pieces }).ok).toBe(true)
    await expectSame()

    // 7. Delete single row and column
    expect(tableCommands.deleteLines(pc.services, 'row')).toBe(true)
    expect(run(mob.services, { action: 'deleteRow' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:delete-row')
    expect(tableCommands.deleteLines(pc.services, 'col')).toBe(true)
    expect(run(mob.services, { action: 'deleteCol' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:delete-col')
    await expectSame()

    // 8. The same bytes in HWP too
    const mobHwp = mob.bridge.doc.exportHwp()
    expect(Buffer.compare(Buffer.from(mobHwp), Buffer.from(pc.bridge.doc.exportHwp()))).toBe(0)

    // 9. Undo round-trip restores exact previous dimensions
    const beforeDeleteRowCount = mob.bridge.getTableDimensions(0, ppi, ci).rowCount
    expect(run(mob.services, { action: 'insertRowBelow' }).ok).toBe(true)
    expect(mob.bridge.getTableDimensions(0, ppi, ci).rowCount).toBe(beforeDeleteRowCount + 1)
    expect(mob.undo()).toBe(true)
    expect(mob.bridge.getTableDimensions(0, ppi, ci).rowCount).toBe(beforeDeleteRowCount)

    // 10. Delete whole table: routes to table:delete and matches the engine's own deletion
    pc.bridge.doc.deleteTableControl(0, ppi, ci)
    expect(run(mob.services, { action: 'deleteTable' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:delete')
    await expectSame()
    expect(readMobileTableState(mob.services)).toBeNull()

    pc.bridge.doc.free()
    mob.bridge.doc.free()
  })

  it('leaves the caret in its cell when a row or a column is put in', () => {
    const { bytes, pos } = makeDocWithTable(4, 3)
    const ci = pos.controlIndex!
    // 3행 2열 is the eighth cell of the 4 × 3 table; a fourth column makes that number 2행 4열
    const start: CursorPos = {
      ...pos,
      cellIndex: 7,
      cellPath: [{ controlIndex: ci, cellIndex: 7, cellParaIndex: 0 }],
    }
    const run = createMobileTableStructure()
    const cases = [
      ['insertRowAbove', 3, 1],
      ['insertRowBelow', 2, 1],
      ['insertColLeft', 2, 2],
      ['insertColRight', 2, 1],
    ] as const
    for (const [action, row, col] of cases) {
      const mob = createStudioHarness(new HwpDocument(bytes), start)
      Object.assign(mob.ih.cursor, { moveTo: mob.setPos })
      expect(readMobileTableState(mob.services)).toMatchObject({ row: 2, col: 1 })
      const res = run(mob.services, { action })
      expect(res, action).toMatchObject({ ok: true, state: { row, col } })
      const at = mob.ih.getCursorPosition()
      expect(at.cellPath?.at(-1)?.cellIndex, action).toBe(at.cellIndex)
      mob.bridge.doc.free()
    }
  })

  it('does the same to a nested table (table inside a table) and a table inside a text box', async () => {
    const run = createMobileTableStructure()

    // Case A: table inside a table (nested-depth2.hwp, para 1, path [0,0] -> [0,0])
    const nestedBytes = readFileSync(join(FIXTURES, 'nested-depth2.hwp'))
    const nestedPos: CursorPos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
      cellPath: [
        { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
        { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
      ],
    }
    const refNested = createStudioHarness(new HwpDocument(nestedBytes), nestedPos)
    const mobNested = createStudioHarness(new HwpDocument(nestedBytes), nestedPos)

    expect(readMobileTableState(mobNested.services)?.isNested).toBe(true)
    const inNested = nestedTableCommand('table:insert-row-below', refNested.services)
    expect(tableCommands.insertLines(inNested, 'row', false)).toBe(true)
    expect(run(mobNested.services, { action: 'insertRowBelow' }).ok).toBe(true)
    expect(mobNested.dispatchedCommands.at(-1)).toBe('table:insert-row-below')
    expect(await sectionXml(mobNested.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refNested.bridge.doc.exportHwpx()),
    )

    // Deleting inner table leaves outer table intact and returns ok:true as depth drops from 2 to 1
    const outerCellPath = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
    refNested.bridge.deleteCellTableControlByPath(0, 1, outerCellPath, 0)
    const delNested = run(mobNested.services, { action: 'deleteTable' })
    expect(delNested.ok).toBe(true)
    expect(delNested.state?.isNested).toBe(false)
    expect(mobNested.dispatchedCommands.at(-1)).toBe('table:delete')
    expect(await sectionXml(mobNested.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refNested.bridge.doc.exportHwpx()),
    )
    refNested.bridge.doc.free()
    mobNested.bridge.doc.free()

    // Case B: table inside a text box (textbox-table.hwp, para 0, path [2,0] -> [0,0])
    const tbBytes = readFileSync(join(FIXTURES, 'textbox-table.hwp'))
    const tbPos: CursorPos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 0,
      controlIndex: 2,
      cellIndex: 0,
      cellParaIndex: 0,
      cellPath: [
        { controlIndex: 2, cellIndex: 0, cellParaIndex: 0 },
        { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
      ],
      isTextBox: true,
    }
    const refTb = createStudioHarness(new HwpDocument(tbBytes), tbPos)
    const mobTb = createStudioHarness(new HwpDocument(tbBytes), tbPos)

    const tbState = readMobileTableState(mobTb.services)
    expect(tbState?.inTable).toBe(true)
    expect(tbState?.isNested).toBe(true)

    const inTextBox = nestedTableCommand('table:insert-col-right', refTb.services)
    expect(tableCommands.insertLines(inTextBox, 'col', false)).toBe(true)
    expect(run(mobTb.services, { action: 'insertColRight' }).ok).toBe(true)
    expect(mobTb.dispatchedCommands.at(-1)).toBe('table:insert-col-right')
    expect(await sectionXml(mobTb.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refTb.bridge.doc.exportHwpx()),
    )

    refTb.bridge.doc.free()
    mobTb.bridge.doc.free()
  })

  it('splits every column of a block of several rows into rows (issue #1036)', () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()
    run(h.services, { action: 'enterCellSelect' })
    run(h.services, { action: 'selectScope', scope: 'table' })
    expect(run(h.services, { action: 'splitCells', rows: 2, cols: 1 }).ok).toBe(true)
    expect(
      h.bridge.getTableDimensions(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!),
    ).toMatchObject({ rowCount: 6, colCount: 3, cellCount: 18 })
    h.bridge.doc.free()
  })

  it('refuses last row/col delete, single-cell merge, 1x1 split, and multi-row deletion leaving 0 rows', () => {
    const { bytes, pos } = makeDocWithTable(2, 2)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Merge without multi-cell selection -> refused
    expect(run(h.services, { action: 'mergeCells' })).toMatchObject({
      ok: false,
      reason: 'need_multi_cells',
    })

    // 1x1 split -> refused
    expect(run(h.services, { action: 'splitCells', rows: 1, cols: 1 })).toMatchObject({
      ok: false,
      reason: 'invalid_split',
    })

    // Select all rows and try deleteRow -> refused (would delete all rows)
    run(h.services, { action: 'enterCellSelect' })
    run(h.services, { action: 'selectScope', scope: 'table' })
    expect(run(h.services, { action: 'deleteRow' })).toMatchObject({
      ok: false,
      reason: 'last_row',
    })
    expect(run(h.services, { action: 'deleteCol' })).toMatchObject({
      ok: false,
      reason: 'last_col',
    })
    run(h.services, { action: 'exitCellSelect' })

    // Delete 1 row (2 -> 1), then deleting last row is refused
    expect(run(h.services, { action: 'deleteRow' }).ok).toBe(true)
    expect(run(h.services, { action: 'deleteRow' })).toMatchObject({
      ok: false,
      reason: 'last_row',
    })

    // Delete 1 col (2 -> 1), then deleting last col is refused
    expect(run(h.services, { action: 'deleteCol' }).ok).toBe(true)
    expect(run(h.services, { action: 'deleteCol' })).toMatchObject({
      ok: false,
      reason: 'last_col',
    })

    h.bridge.doc.free()
  })

  it('returns refusal code without mutating document when equalize hits a merged cell boundary', async () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Merge (1,1)-(2,1), then select a block (0,0)-(1,2) whose lower edge cuts through it
    run(h.services, { action: 'enterCellSelect' })
    h.ih.cursor.setCellSelectionAnchor(1, 1)
    h.ih.cursor.setCellSelectionFocus(2, 1)
    expect(run(h.services, { action: 'mergeCells' }).ok).toBe(true)

    const beforeXml = await sectionXml(h.bridge.doc.exportHwpx())
    run(h.services, { action: 'enterCellSelect' })
    h.ih.cursor.setCellSelectionAnchor(0, 0)
    h.ih.cursor.setCellSelectionFocus(1, 2)
    const res = run(h.services, { action: 'equalWidth' })
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('merged_boundary')
    expect(await sectionXml(h.bridge.doc.exportHwpx())).toBe(beforeXml)

    h.bridge.doc.free()
  })

  it('mobile extension (not in PC studio): deletes multiple selected rows in a single undo step matching sequential engine row deletions', async () => {
    const { bytes, pos } = makeDocWithTable(4, 2)
    const refDoc = new HwpDocument(bytes)
    const mob = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Reference: direct engine API deletes rows 2 then 1
    refDoc.deleteTableRow(0, pos.parentParaIndex!, pos.controlIndex!, 2)
    refDoc.deleteTableRow(0, pos.parentParaIndex!, pos.controlIndex!, 1)

    run(mob.services, { action: 'enterCellSelect' })
    mob.ih.cursor.setCellSelectionAnchor(1, 0)
    mob.ih.cursor.setCellSelectionFocus(2, 0)
    const beforeUndos = mob.undoCount()
    const res = run(mob.services, { action: 'deleteRow' })
    expect(res.ok).toBe(true)
    expect(res.state?.rowCount).toBe(2)
    expect(res.state?.inCellSelectionMode).toBe(false)
    expect(mob.undoCount()).toBe(beforeUndos + 1)
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // Single undo brings back all 4 rows
    expect(mob.undo()).toBe(true)
    expect(mob.bridge.getTableDimensions(0, pos.parentParaIndex!, pos.controlIndex!).rowCount).toBe(
      4,
    )

    refDoc.free()
    mob.bridge.doc.free()
  })

  it('reports ok:false when dispatcher swallows a safeTableOp failure without mutating the table', () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Simulate rhwp-studio safeTableOp swallowing an exception: dispatch returns true (not false)
    // while leaving the document completely unchanged.
    h.ih.dispatcher.dispatch = () => true

    expect(run(h.services, { action: 'insertRowAbove' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'insertRowBelow' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'insertColLeft' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'insertColRight' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'deleteRow' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'deleteCol' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'deleteTable' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })

    // Merge also returns ok:false even if the command exited cell selection without changing cellCount
    run(h.services, { action: 'enterCellSelect' })
    h.ih.cursor.setCellSelectionAnchor(0, 0)
    h.ih.cursor.setCellSelectionFocus(0, 1)
    h.ih.dispatcher.dispatch = () => {
      h.ih.exitCellSelectionMode()
      return true
    }
    expect(run(h.services, { action: 'mergeCells' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })

    h.bridge.doc.free()
  })
})
