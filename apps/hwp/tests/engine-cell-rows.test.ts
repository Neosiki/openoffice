/**
 * What is below deleted paragraphs of a cell moves up, and a row is as low as Hangul has it as soon
 * as what made it tall is gone from its cells, with the rows around a table inside a cell.
 *
 * Measured 2026-12-26 in Hangul Office 2024 on public forms: the last two paragraphs of a cell
 * deleted took a table from 866 to 828 px, from 280 to 264 and from 126 to 121. The engine left the
 * row as it was until the file was opened again, after paragraphs in a table treated as a character
 * and after a picture or a table in any. Paragraphs deleted from the middle of a cell left their
 * room empty, in the file opened again too: 95 of 242 deletions in public forms (app 0.14.4 too).
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { agentPlugin, type AgentPluginHost } from '../studio-plugin/agent-plugin.mjs'
import { type Step, type TableEditor, type TablePlace, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const openEditor = (bytes: Uint8Array, at: TablePlace) => tableEditor(new HwpDocument(bytes), at)
const fixture = (name: string, at: TablePlace) =>
  openEditor(readFileSync(join(import.meta.dirname, 'fixtures', name)), at)

/** A 3×2 table of a saved document, five lines of text in the first cell of every row. */
function savedTable(treatAsChar: boolean) {
  const doc = new HwpDocument(
    readFileSync(join(import.meta.dirname, '../src/renderer/assets/blank.hwp')),
  )
  const where = { sectionIdx: 0, paraIdx: 0, charOffset: 0, rowCount: 3, colCount: 2, treatAsChar }
  const { paraIdx, controlIdx } = JSON.parse(doc.createTableEx(JSON.stringify(where)))
  const at = { ppi: paraIdx, ci: controlIdx }
  const editor = tableEditor(doc, at)
  for (const row of [0, 1, 2]) editor.write(row, 0, '하나', '둘', '셋', '넷', '다섯')
  return openEditor(doc.exportHwp(), at)
}

/** The rows draw as they do in the file opened again. */
function expectAsReopened(editor: TableEditor) {
  const again = editor.reopened().rows()
  const rows = editor.rows()
  expect(rows).toHaveLength(again.length)
  rows.forEach((height, row) => expect(Math.abs(height - again[row]!)).toBeLessThan(90))
}

/** The path to a paragraph of a cell of the editor's table, a table of the body. */
function cellAt({ pos }: TableEditor, cellIndex: number, cellParaIndex: number) {
  const path: Step[] = [{ controlIndex: pos.controlIndex as number, cellIndex, cellParaIndex }]
  return { ppi: pos.parentParaIndex as number, path }
}

/** Where the paragraphs of a cell are on the page. */
function tops({ wasm }: TableEditor, ppi: number, path: Step[]): number[] {
  const at = (cellParaIndex: number) => [{ ...path[0]!, cellParaIndex }]
  const count = wasm.getCellParagraphCountByPath(0, ppi, at(0)) as number
  return Array.from({ length: count }, (_, i) => wasm.getCursorRectByPath(0, ppi, at(i), 0).y)
}

/** Deletes whole paragraphs of a cell as the studio does with text selected over them. */
function deleteParagraphs(editor: TableEditor, ppi: number, steps: Step[], to: number) {
  const { wasm } = editor
  const from = steps[steps.length - 1]!.cellParaIndex
  const at = (cellParaIndex: number) =>
    JSON.stringify([...steps.slice(0, -1), { ...steps[steps.length - 1], cellParaIndex }])
  const end = wasm.getCellParagraphLengthByPath(0, ppi, at(to), true)
  return wasm.deleteRangeInCellByPath(0, ppi, at(from), from, 0, to, end, true)
}

describe.each([
  ['floating', false],
  ['treat-as-char', true],
])('the rows of a saved %s table', (_, treatAsChar) => {
  it('are low when a cell block is emptied', () => {
    const editor = savedTable(treatAsChar)
    const [first, second, third] = editor.rows() as [number, number, number]
    editor.select([1, 0], [1, 0])
    editor.press('ctrl+e')
    const now = editor.rows()
    expect(now[1]).toBeLessThan(second / 2)
    expect([now[0], now[2]]).toEqual([first, third])
    expectAsReopened(editor)
    editor.undo()
    expect(editor.rows()).toEqual([first, second, third])
  })

  it('are lower when paragraphs of a cell are deleted', () => {
    const editor = savedTable(treatAsChar)
    const [, second] = editor.rows() as number[]
    const { ppi, path } = cellAt(editor, 2, 1)
    expect(deleteParagraphs(editor, ppi, path, 3)).toMatchObject({ ok: true })
    expect(editor.texts()[1]![0]).toBe('하나\n\n다섯')
    expect(editor.rows()[1]).toBeLessThan(second! * 0.8)
    expectAsReopened(editor)
  })

  it('leave no empty room where paragraphs of a cell were', () => {
    const editor = savedTable(treatAsChar)
    const { ppi, path } = cellAt(editor, 2, 1)
    const [first, second] = tops(editor, ppi, path)
    deleteParagraphs(editor, ppi, path, 3)
    const line = second! - first!
    const now = tops(editor, ppi, path)
    expect(now.map((y) => Math.round((y - now[0]!) / line))).toEqual([0, 1, 2])
    const again = editor.reopened()
    expect(tops(again, ppi, path)).toEqual(now)
  })
})

describe('what the AI takes out of a cell of a treat-as-char table', () => {
  /** The app's plugin on the document of an editor. */
  function pluginOn({ doc }: TableEditor) {
    return agentPlugin.activate({
      read: (fn: (d: HwpDocument) => unknown) => fn(doc),
      transaction: (_label: string, fn: (tx: never) => unknown) =>
        fn({ doc: () => doc, deferPagination: () => {} } as never),
      events: { on: () => 0 },
      automation: { registerCommand: () => {}, execute: () => ({ ok: false }) },
    } as unknown as AgentPluginHost)
  }

  it('leaves the lines below it one under another and the row as low as they are', () => {
    const editor = savedTable(true)
    const { ppi, path } = cellAt(editor, 2, 0)
    const [, second] = editor.rows() as number[]
    const [first, next] = tops(editor, ppi, path)
    // the one of the second row
    expect(pluginOn(editor).deleteParagraph('둘', 2)).toMatchObject({ ok: true, inTable: true })
    expect(editor.texts()[1]![0]).toBe('하나\n셋\n넷\n다섯')
    const now = tops(editor, ppi, path)
    expect(now.map((y) => Math.round((y - now[0]!) / (next! - first!)))).toEqual([0, 1, 2, 3])
    expect(editor.rows()[1]).toBeLessThan(second! * 0.9)
    expectAsReopened(editor)
  })

  it('takes the row down when a guide of several lines gives way to an answer', () => {
    const editor = savedTable(true)
    const [, second] = editor.rows() as number[]
    const filled = pluginOn(editor).fillCells(1, [{ row: 2, col: 1, text: '답' }], true)
    expect(filled).toMatchObject({ ok: true, count: 1 })
    expect(editor.texts()[1]![0]).toBe('답')
    expect(editor.rows()[1]).toBeLessThan(second! / 2)
    expectAsReopened(editor)
  })
})

describe('a row that held an object', () => {
  const CONTENTS = { ppi: 1 }
  it.each([
    ['picture', 'deleteCellPictureControlByPath', 2, 0],
    ['table', 'deleteCellTableControlByPath', 3, 1],
  ])('is lower when the %s is deleted', (_, call, cellIndex, cellParaIndex) => {
    const editor = fixture('table-paste-contents.hwp', CONTENTS)
    const { row } = editor.cells()[cellIndex]!
    const before = editor.rows()[row]!
    const path = [{ controlIndex: 0, cellIndex, cellParaIndex }]
    expect(editor.wasm[call]!(0, 1, path, 0)).toMatchObject({ ok: true })
    expect(editor.rows()[row]).toBeLessThan(before * 0.8)
    expectAsReopened(editor)
  })
})

describe('the rows around a table inside a cell', () => {
  const OUTER = { ppi: 1 }
  const INNER = { ppi: 1, above: [{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }] }

  /** The inner table and the one around it over one document, five lines in an inner cell. */
  function nested() {
    const made = fixture('nested-depth2.hwp', INNER)
    made.write(0, 1, '하나', '둘', '셋', '넷', '다섯')
    const inner = openEditor(made.doc.exportHwp(), INNER)
    return { inner, outer: tableEditor(inner.doc, OUTER) }
  }

  it('follow when its cells are emptied, and come back with undo', () => {
    const { inner, outer } = nested()
    const before = outer.rows()
    inner.select([0, 1], [0, 1])
    inner.press('ctrl+e')
    expect(outer.rows()[0]).toBeLessThan(before[0]! * 0.8)
    expectAsReopened(outer)
    inner.undo()
    expect(outer.rows()).toEqual(before)
  })

  it('follow when paragraphs of its cell are deleted', () => {
    const { inner, outer } = nested()
    const before = outer.rows()
    const path = [...INNER.above, { controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }]
    deleteParagraphs(inner, 1, path, 3)
    expect(outer.rows()[0]).toBeLessThan(before[0]! * 0.8)
    expectAsReopened(outer)
  })

  it('follow when a row of it is added and deleted', () => {
    const { inner, outer } = nested()
    const [before] = outer.rows() as [number]
    inner.go(0, 0)
    inner.run('table:insert-row-below')
    expectAsReopened(outer)
    expect(outer.rows()[0]).toBeGreaterThan(before)
    inner.go(0, 0)
    inner.run('table:delete-row')
    expect(outer.rows()[0]).toBeLessThan(before)
    expectAsReopened(outer)
  })
})

describe('the engine is left to itself', () => {
  it('with letters of one paragraph, and in a batch someone else began', () => {
    const editor = savedTable(true)
    const { ppi, path } = cellAt(editor, 2, 0)
    const measured = vi.spyOn(editor.doc, 'insertTableRow')
    editor.wasm.deleteRangeInCellByPath(0, ppi, JSON.stringify(path), 0, 0, 0, 1, true)
    editor.wasm.runInBatch(() => deleteParagraphs(editor, ppi, path, 3))
    expect(editor.texts()[1]![0]).toBe('\n다섯')
    expect(measured).not.toHaveBeenCalled()
  })

  it('with the text of a text box', () => {
    const at = { ppi: 0, above: [{ controlIndex: 2, cellIndex: 0, cellParaIndex: 0 }] }
    const { doc, wasm } = fixture('textbox-table.hwp', { ...at, isTextBox: true })
    const box = JSON.stringify(at.above)
    const count = wasm.getCellParagraphCountByPath(0, 0, box) as number
    doc.splitParagraphInCellByPath(0, 0, box, 0)
    expect(wasm.deleteRangeInCellByPath(0, 0, box, 0, 0, 1, 0, true)).toMatchObject({ ok: true })
    expect(wasm.getCellParagraphCountByPath(0, 0, box)).toBe(count)
  })
})

describe('what is left of an emptied cell', () => {
  it('has the look at the end of its last paragraph', () => {
    const editor = savedTable(false)
    const at = (paragraph: number) => {
      const { ppi, path } = cellAt(editor, 0, paragraph)
      return [0, ppi, path] as const
    }
    const size = (paragraph: number, offset: number) =>
      editor.wasm.getCellCharPropertiesAtByPath(...at(paragraph), offset).fontSize
    const setSize = (paragraph: number, start: number, end: number, fontSize: number) =>
      editor.wasm.applyCharFormatInCellByPath(...at(paragraph), start, end, { fontSize })
    setSize(0, 0, 2, 2400)
    setSize(4, 0, 1, 1800)
    setSize(4, 1, 2, 800)
    const last = size(4, 2)
    editor.select([0, 0], [0, 0])
    editor.press('ctrl+e')
    expect(size(0, 0)).toBe(last)
    expect(last).not.toBe(2400)
  })
})
