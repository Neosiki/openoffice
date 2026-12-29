/**
 * The studio's editor over the real engine, as much of it as the app's table commands use
 * (studio-plugin/hancom-keys.mjs): the bridge, the caret, the cell block, a selected table and one
 * undo step for each edit. The commands run as the app registers them.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HwpDocument } from '@rhwp/core'
import { pasteHtmlIntoCell, pasteIntoCell } from '../studio-plugin/cell-edits.mjs'
import {
  emptyBlockCells,
  hancomCellBlockKey,
  hancomCellKey,
  hancomCommands,
  hancomDragLine,
  hancomTableObjectKey,
  nestedTableCommand,
  takeOutOfCell,
} from '../studio-plugin/hancom-keys.mjs'
import { blockRange, cellAt, holdsCell } from '../studio-plugin/table-grid.mjs'
import { rowHeights } from '../studio-plugin/table-structure.mjs'

export type Bridge = Record<string, (...args: any[]) => any>

export interface Step {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}

export interface Cell {
  cellIdx: number
  row: number
  col: number
  rowSpan: number
  colSpan: number
  width: number
  height: number
}

/** Where a table is: its paragraph and number, and the cells it lies in, the outermost first. */
export interface TablePlace {
  ppi: number
  ci?: number
  above?: Step[]
  isTextBox?: boolean
}

interface Block {
  anchor: { row: number; col: number }
  focus: { row: number; col: number }
  excluded: string[]
}

const ZONE_CALL = /^setCellZoneProperties/

const KEY_NAMES: Record<string, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  home: 'Home',
  end: 'End',
  pgup: 'PageUp',
  pgdn: 'PageDown',
  tab: 'Tab',
  enter: 'Enter',
  esc: 'Escape',
  del: 'Delete',
}

/**
 * The studio's bridge (core/wasm-bridge.ts) over an engine document: objects go to the engine as
 * JSON, and its JSON answers come back parsed. The calls it hands on otherwise are in `own`.
 */
export function bridgeOf(engine: HwpDocument): Bridge {
  const doc = engine as unknown as Bridge
  let inBatch = false
  const own: Bridge = {
    exportControlHtml: (sec, para, ci, path = '') => doc.exportControlHtml(sec, para, path, ci),
    copyControl: (sec, para, ci, path = '') => doc.copyControl(sec, para, path, ci),
    getCellParagraphLengthByPath: (sec, para, path, atCaret = false) =>
      atCaret
        ? doc.getCellLogicalLengthByPath(sec, para, asJson(path))
        : doc.getCellParagraphLengthByPath(sec, para, asJson(path)),
    deleteRangeInCellByPath: (sec, para, path, from, start, to, end, atCaret = false) => {
      const name = atCaret ? 'deleteRangeInCellByPathLogical' : 'deleteRangeInCellByPath'
      const take = () => doc[name](sec, para, path, from, start, to, end)
      const hasObject =
        doc.getCellLogicalLengthByPath(sec, para, path) !==
        doc.getCellParagraphLengthByPath(sec, para, path)
      if (from === to && !hasObject) return take()
      return takeOutOfCell(bridge, sec, para, JSON.parse(path), take)
    },
    ...Object.fromEntries(
      ['Table', 'Picture', 'Shape'].map((kind) => {
        const name = `deleteCell${kind}ControlByPath`
        const call: Bridge[string] = (sec, para, path, ci) =>
          takeOutOfCell(bridge, sec, para, JSON.parse(path), () => doc[name](sec, para, path, ci))
        return [name, call]
      }),
    ),
    pasteInternalInCellByPath: (sec, para, path, offset) =>
      pasteIntoCell(bridge, sec, para, JSON.parse(path), () =>
        doc.pasteInternalInCellByPath(sec, para, path, offset),
      ),
    pasteHtmlInCellByPath: (sec, para, path, offset, html) =>
      pasteHtmlIntoCell(bridge, sec, para, JSON.parse(path), () =>
        doc.pasteHtmlInCellByPath(sec, para, path, offset, html),
      ),
  }
  const bridge: Bridge = new Proxy({} as Bridge, {
    get(_, name: string) {
      if (name === 'doc') return engine
      if (name === 'isInBatch') return inBatch
      if (name === 'runInBatch') {
        return (run: () => unknown) => {
          if (inBatch) return run()
          doc.beginBatch()
          inBatch = true
          try {
            return run()
          } finally {
            inBatch = false
            doc.endBatch()
          }
        }
      }
      const call = own[name] ?? doc[name]?.bind(doc)
      if (typeof call !== 'function') return undefined
      return (...args: unknown[]) => {
        const given = ZONE_CALL.test(name) ? args.flatMap(rangeAsNumbers) : args
        const answer = call(...given.map(asJson))
        // a text can begin like an answer
        const isAnswer = typeof answer === 'string' && /^[[{]/.test(answer)
        return isAnswer && !name.startsWith('getText') ? JSON.parse(answer) : answer
      }
    },
  })
  return bridge
}

const asJson = (arg: unknown) =>
  arg !== null && typeof arg === 'object' ? JSON.stringify(arg) : arg

const rangeAsNumbers = (arg: unknown): unknown[] => {
  const range = arg as Record<string, number> | null
  if (typeof range !== 'object' || range?.startRow === undefined) return [arg]
  return [range.startRow, range.startCol, range.endRow, range.endCol]
}

/** A new document with one table of `rows` × `cols` cells in its first paragraph. */
export function documentWithTable(rows: number, cols: number) {
  const blank = readFileSync(join(import.meta.dirname, '../src/renderer/assets/blank.hwp'))
  const doc = new HwpDocument(blank)
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, rows, cols))
  return { doc, at: { ppi: paraIdx as number, ci: controlIdx as number } }
}

export type TableEditor = ReturnType<typeof tableEditor>

/**
 * An editor with the caret in the first cell of a table. What the commands say is in `said`.
 * `studio` has more of the studio's parts, its dialog shell for one (dialog-shell.ts).
 */
export function tableEditor(
  doc: HwpDocument,
  { ppi, ci = 0, above = [], isTextBox }: TablePlace,
  studio: Record<string, unknown> = {},
) {
  const wasm = bridgeOf(doc)
  const said: string[] = []
  const undoSteps: { snapshot: number; pos: Record<string, unknown>; block: Block | null }[] = []
  const flat = { sec: 0, ppi, ci: above[0]?.controlIndex ?? ci }
  const pathTo = (cellIndex: number): Step[] => [
    ...above,
    { controlIndex: ci, cellIndex, cellParaIndex: 0 },
  ]
  let block: Block | null = null
  /** The studio's kinds of cell block: 1 one cell, 2 one that grows, 3 the whole table. */
  let phase = 1
  let isSelected = false
  let pos: Record<string, unknown> = {}

  const count = () => wasm.getTableDimensionsByPath(0, ppi, pathTo(0)).cellCount as number
  const cells = (): Cell[] =>
    Array.from({ length: count() }, (_, cellIdx) => {
      const { row, col, rowSpan, colSpan } = wasm.getCellInfoByPath(0, ppi, pathTo(cellIdx))
      const { width, height } = wasm.getCellPropertiesByPath(0, ppi, pathTo(0), cellIdx)
      return { cellIdx, row, col, rowSpan, colSpan, width, height }
    })
  const caretAt = (cellIndex: number) => ({
    sectionIndex: 0,
    paragraphIndex: 0,
    charOffset: 0,
    parentParaIndex: ppi,
    controlIndex: flat.ci,
    cellIndex,
    cellParaIndex: 0,
    cellPath: pathTo(cellIndex),
    ...(isTextBox ? { isTextBox } : {}),
  })
  pos = caretAt(0)

  const cursor = {
    getPosition: () => pos,
    getRect: () => null,
    isInCell: () => true,
    isInTextBox: () => isTextBox === true,
    isInHeaderFooter: () => false,
    isInFootnote: () => false,
    isInCellSelectionMode: () => block !== null,
    isProtectedCellSelectionMode: () => false,
    isInTableObjectSelection: () => isSelected,
    getSelectedTableRef: () => (isSelected ? { ...flat, cellPath: tablePath() } : null),
    getCellTableContext: () => ({ ...flat, cellPath: tablePath() }),
    getSelectedCellRange: () => block && blockRange(cells(), block.anchor, block.focus),
    getExcludedCells: () => new Set(block?.excluded),
    getResolvedCellSelection() {
      const range = cursor.getSelectedCellRange()
      const all = cells()
      const cellIndices = all
        .filter((cell) => range && holdsCell(range, cell))
        .map((c) => c.cellIdx)
      return range && { range, cellIndices, cells: all }
    },
    getCellSelectionFocus: () => block?.focus,
    getCellSelectionPhase: () => phase,
    enterCellSelectionMode() {
      const { row, col } = cells()[pos.cellIndex as number]
      block = { anchor: { row, col }, focus: { row, col }, excluded: [] }
      phase = 1
      return true
    },
    exitCellSelectionMode: () => ih.exitCellSelectionMode(),
    advanceCellSelectionPhase() {
      phase += 1
      if (!block || phase < 3) return
      const { rowCount, colCount } = wasm.getTableDimensionsByPath(0, ppi, pathTo(0))
      block.anchor = { row: 0, col: 0 }
      block.focus = { row: rowCount - 1, col: colCount - 1 }
    },
    setCellSelectionAnchor(row: number, col: number) {
      block = { anchor: { row, col }, focus: { row, col }, excluded: [] }
      phase = 1
    },
    setCellSelectionFocus(row: number, col: number) {
      if (block) block.focus = { row, col }
    },
    clearSelection() {},
    /** The caret to the start of a cell, or to the end of its text. */
    moveToCellByIndex(
      _sec: number,
      _ppi: number,
      _ci: number,
      _path: unknown,
      cellIdx: number,
      where: string,
    ) {
      pos = caretAt(cellIdx)
      if (where !== 'end') return
      const path = pathTo(cellIdx)
      const cellParaIndex = wasm.getCellParagraphCountByPath(0, ppi, path) - 1
      path[path.length - 1].cellParaIndex = cellParaIndex
      const charOffset = wasm.getCellParagraphLengthByPath(0, ppi, path)
      pos = { ...pos, charOffset, paragraphIndex: cellParaIndex, cellParaIndex, cellPath: path }
    },
    captureCellSelection: () => structuredClone(block),
    restoreCellSelection(state: Block) {
      block = structuredClone({ ...state, excluded: state.excluded ?? [] })
      return true
    },
  }
  const tablePath = () => (above.length > 0 ? pathTo(0) : undefined)

  const ih = {
    wasm,
    cursor,
    getCursorPosition: () => pos,
    getSelectedTableRef: () => cursor.getSelectedTableRef(),
    hasMultiCellSelection: () => (cursor.getResolvedCellSelection()?.cellIndices.length ?? 0) > 1,
    executeOperation(desc: { operation(bridge: Bridge): Record<string, unknown> | null }) {
      const before = { snapshot: doc.saveSnapshot(), pos, block }
      const next = desc.operation(wasm)
      if (next === null) return
      undoSteps.push(before)
      pos = next
    },
    /** As the app has it (scripts/rhwp-patches.mjs, studio-cell-block-empty). */
    clearSelectedCellBlock() {
      const selection = cursor.getResolvedCellSelection()
      if (!selection) return false
      ih.executeOperation({
        operation: (bridge) =>
          emptyBlockCells(bridge, { ...flat, cellPath: tablePath() }, selection.cellIndices)
            ? pos
            : null,
      })
      return true
    },
    updateCellSelection() {},
    updateCaret() {},
    focus() {},
    exitCellSelectionMode() {
      block = null
    },
    dispatcher: {
      isEnabled: () => true,
      dispatch: (id: string, params?: unknown) => run(id, params),
    },
  }
  const services = { wasm, getInputHandler: () => ih, eventBus: { emit() {} } }
  const commands = new Map<string, { execute(services: unknown, params?: unknown): unknown }>(
    hancomCommands('en', {
      showToast: ({ message }: { message: string }) => said.push(message),
      ...studio,
    }).map((command: { id: string }) => [command.id, command]),
  )

  /**
   * Runs a command as the studio's dispatcher does, on the table's own services. Whether it made
   * an undo step.
   */
  function run(id: string, params?: unknown) {
    const scoped = nestedTableCommand(id, services)
    const before = undoSteps.length
    if (scoped !== false) commands.get(id)!.execute(scoped ?? services, params)
    return undoSteps.length > before
  }

  /** The number of the cell over a place. */
  const cellOver = (row: number, col: number) => cellAt(cells(), row, col).cellIdx as number
  return {
    wasm,
    ih,
    services,
    said,
    cells,
    doc,
    scoped,
    get pos() {
      return pos
    },
    get block() {
      return block
    },
    get undoCount() {
      return undoSteps.length
    },
    /** The caret into the cell over a place, without a block. */
    go(row: number, col: number) {
      block = null
      isSelected = false
      pos = caretAt(cellOver(row, col))
    },
    /** A cell block between two places; the caret goes along to the second, as in the studio. */
    select(from: [number, number], to: [number, number], excluded: string[] = []) {
      isSelected = false
      pos = caretAt(cellOver(...to))
      const [anchor, focus] = [from, to].map(([row, col]) => ({ row, col }))
      block = { anchor, focus, excluded }
    },
    selectTable() {
      block = null
      isSelected = true
    },
    run,
    /** Presses keys one after another: "alt+right", "f5", "shift+tab". */
    press(...combos: string[]) {
      for (const combo of combos) {
        const mods = combo.split('+')
        const name = mods.pop()!
        const e = {
          key: KEY_NAMES[name] ?? (name.length > 1 ? name.toUpperCase() : name),
          code: '',
          ctrlKey: mods.includes('ctrl'),
          altKey: mods.includes('alt'),
          shiftKey: mods.includes('shift'),
          metaKey: false,
          preventDefault() {},
        }
        const taken =
          hancomTableObjectKey(ih, e) || hancomCellBlockKey(ih, e) || hancomCellKey(ih, e)
        // the studio's own: F5 opens the block on the caret's cell
        if (!taken && e.key === 'F5') cursor.enterCellSelectionMode()
      }
    },
    /**
     * Drags the line after the cell over a place (its right edge, 'col', or its lower one, 'row')
     * by `delta` HWPUNIT with the mouse, the keys held as in "ctrl+shift".
     */
    drag(axis: 'col' | 'row', [row, col]: [number, number], delta: number, held = '') {
      const line = {
        edge: { type: axis, pageIndex: 0 },
        tableRef: { ...flat, path: tablePath() },
        ieumCell: cellOver(row, col),
      }
      const [ctrlKey, shiftKey] = ['ctrl', 'shift'].map((key) => held.split('+').includes(key))
      return hancomDragLine(ih, line, delta, { ctrlKey, shiftKey }) as boolean
    },
    /** Where the keys lead, as Hangul's status bar has it: "B2", "B2 end", "B2 cell", "B2 block". */
    where() {
      const all = cells()
      const addressOf = ({ row, col }: Cell) => `${String.fromCharCode(65 + col)}${row + 1}`
      if (block) {
        const over = cellAt(all, block.focus.row, block.focus.col)
        return `${addressOf(over)} ${phase === 1 ? 'cell' : 'block'}`
      }
      const isEnd = pos.charOffset !== 0 || pos.cellParaIndex !== 0
      return `${addressOf(all[pos.cellIndex as number])}${isEnd ? ' end' : ''}`
    },
    undo() {
      const last = undoSteps.pop()!
      doc.restoreSnapshot(last.snapshot)
      pos = last.pos
      block = last.block
    },
    /** The document as another program finds it: saved and opened again. */
    reopened: () => tableEditor(new HwpDocument(doc.exportHwp()), { ppi, ci, above, isTextBox }),
    /** How tall the rows draw. */
    rows: () => rowHeights(scoped().wasm, flat) as number[],
    /** Every cell as "row,col" with its spans when it is merged. */
    grid: () =>
      cells()
        .map(({ row, col, rowSpan, colSpan }) =>
          rowSpan > 1 || colSpan > 1 ? `${row},${col}(${rowSpan}×${colSpan})` : `${row},${col}`,
        )
        .join(' '),
    /** The cells row by row, each place with the text of the cell over it. */
    texts: () => {
      const { rowCount, colCount } = wasm.getTableDimensionsByPath(0, ppi, pathTo(0))
      const all = cells()
      const textOf = new Map(all.map(({ cellIdx }) => [cellIdx, textIn(cellIdx)]))
      return Array.from({ length: rowCount }, (_, row) =>
        Array.from({ length: colCount }, (_, col) => textOf.get(cellAt(all, row, col).cellIdx)!),
      )
    },
    /** The text of a cell, its paragraphs as lines. */
    textIn,
    /** Writes where it is into every cell: "r0c0", "r0c1" and so on. */
    fill() {
      for (const { cellIdx, row, col } of cells()) {
        wasm.insertTextInCellByPath(0, ppi, pathTo(cellIdx), 0, `r${row}c${col}`)
      }
      return this
    },
    /** Types into the cell over a place, each text a paragraph. */
    write(row: number, col: number, ...lines: string[]) {
      const cell = cellOver(row, col)
      lines.forEach((line, i) => {
        const path = pathTo(cell)
        path[path.length - 1].cellParaIndex = i
        if (i > 0) {
          const last = path.map((step) => ({ ...step }))
          last[last.length - 1].cellParaIndex = i - 1
          const end = wasm.getCellParagraphLengthByPath(0, ppi, last)
          wasm.splitParagraphInCellByPath(0, ppi, last, end)
        }
        wasm.insertTextInCellByPath(0, ppi, path, 0, line)
      })
    },
  }

  function textIn(cellIdx: number): string {
    const path = pathTo(cellIdx)
    const paragraphs = wasm.getCellParagraphCountByPath(0, ppi, path) as number
    return Array.from({ length: paragraphs }, (_, i) => {
      path[path.length - 1].cellParaIndex = i
      return wasm.getTextInCellByPath(0, ppi, path, 0, 1000)
    }).join('\n')
  }

  /** The services that reach the table by the numbers of the outermost one. */
  function scoped(): typeof services {
    return nestedTableCommand('table:cell-split', services) || services
  }
}
