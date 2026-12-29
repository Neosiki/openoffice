/**
 * 표 뒤집기 (studio-plugin/table-flip.mjs) on the real engine, held against what the dialog of
 * Hancom Hangul 2024 made of the same tables.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'
import { tableCommands } from '../studio-plugin/hancom-keys.mjs'
import { turnedLook, turnedSides, FLIPS } from '../studio-plugin/table-flip.mjs'
import HANGUL from './fixtures/hangul-table-structure.json'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'
import { FIXTURE_TABLES, expectTable, fixtureTable, shown } from './table-fixture'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** The ways as the dialog's digits have them. */
const WAYS = [null, 'rows', 'cols', 'both', 'left', 'half', 'right'] as const
const flip = (editor: TableEditor, way: string, margins = false) =>
  tableCommands.flipSelected(editor.services, way, { margins })

const textsInFileOrder = (editor: TableEditor) => {
  const texts = editor.texts()
  return editor.cells().map(({ row, col }) => texts[row][col])
}

describe('what Hangul’s 표 뒤집기 makes of the same table', () => {
  it.each(HANGUL.flips as [number, number, any, string][])(
    'table %i, way %i',
    (table, digit, wanted, texts) => {
      const editor = fixtureTable(table)
      editor.go(1, 1)
      const caret = textsInFileOrder(editor)[editor.pos.cellIndex as number]
      expect(flip(editor, WAYS[digit]!)).toBe(true)
      expect(textsInFileOrder(editor).join(' ')).toBe(texts)
      expectTable(editor, wanted)
      // the caret goes with its cell
      expect(textsInFileOrder(editor)[editor.pos.cellIndex as number]).toBe(caret)
      const saved = editor.reopened()
      expect(shown(saved)).toEqual(shown(tableEditor(editor.doc, FIXTURE_TABLES[table])))
      expect(textsInFileOrder(saved).join(' ')).toBe(texts)
      editor.undo()
      expect(shown(editor)).toEqual(shown(fixtureTable(table)))
    },
  )
})

describe('a flip', () => {
  it('twice the same way leaves the table as it was', () => {
    for (const way of ['rows', 'cols', 'both', 'half']) {
      const editor = fixtureTable(0)
      const before = editor.cells()
      flip(editor, way)
      flip(editor, way)
      expect(shown(editor)).toEqual(shown(fixtureTable(0)))
      if (way === 'both') continue
      expect(editor.cells().map(({ width }) => width)).toEqual(before.map(({ width }) => width))
    }
  })

  it('keeps the table’s width where rows become columns, and shares it equally', () => {
    const editor = fixtureTable(1)
    flip(editor, 'both')
    const widths = editor
      .cells()
      .filter(({ row }) => row === 0)
      .map(({ width }) => width)
    expect(widths.reduce((all, one) => all + one, 0)).toBe(33000)
    for (const width of widths) expect(Math.abs(width - 33000 / 4)).toBeLessThan(2)
  })

  it.each([false, true])(
    'wraps the text at the width a cell has once turned (as a character: %s)',
    (asChar) => {
      const { doc, at } = documentWithTable(3, 2)
      const editor = tableEditor(doc, at)
      editor.wasm.setTableProperties(0, at.ppi, at.ci, { treatAsChar: asChar })
      editor.write(1, 0, '넓은 칸에서는 몇 줄이던 글이 좁은 칸에서는 더 여러 줄이 된다. '.repeat(3))
      const inCells = <T>(ask: (path: string) => T) =>
        editor
          .cells()
          .map(({ cellIdx }) =>
            ask(JSON.stringify([{ controlIndex: at.ci, cellIndex: cellIdx, cellParaIndex: 0 }])),
          )
      const lines = () =>
        inCells(
          (path) => JSON.parse(doc.getLineInfoInCellByPath(0, at.ppi, path, 0)).lineCount as number,
        )
      const most = Math.max(...lines())
      expect(flip(editor, 'right')).toBe(true)
      const turned = lines()
      expect(Math.max(...turned)).toBeGreaterThan(most)
      expect(editor.reopened().rows()).toEqual(editor.rows())
      // an edit of nothing wraps the text anew
      inCells((path) => doc.insertTextInCellByPath(0, at.ppi, path, 0, ''))
      expect(lines()).toEqual(turned)
    },
  )

  it('turns the margins only when asked', () => {
    const { doc, at } = documentWithTable(2, 2)
    const editor = tableEditor(doc, at)
    const margins = () => {
      const { paddingLeft, paddingRight } = editor.wasm.getTableProperties(0, at.ppi, at.ci)
      return [paddingLeft, paddingRight]
    }
    editor.wasm.setTableProperties(0, at.ppi, at.ci, { paddingLeft: 283, paddingRight: 850 })
    flip(editor, 'cols')
    expect(margins()).toEqual([283, 850])
    flip(editor, 'cols', true)
    expect(margins()).toEqual([850, 283])
  })

  it('is refused for a table with a border over several cells as one, and says so', () => {
    const editor = fixtureTable(0)
    editor.select([1, 1], [1, 2])
    editor.wasm.setCellZoneProperties(
      0,
      0,
      2,
      { startRow: 1, startCol: 1, endRow: 1, endCol: 2 },
      {
        borderLeft: { type: 1, width: 9, color: '#0000ff' },
      },
    )
    expect(flip(editor, 'rows')).toBe(false)
    expect(editor.said.at(-1)).toContain('cannot be flipped')
  })
})

describe('what turns with a cell', () => {
  it('are its sides', () => {
    const sides = ['l', 'r', 't', 'b']
    expect(turnedSides(sides, FLIPS.rows)).toEqual(['l', 'r', 'b', 't'])
    expect(turnedSides(sides, FLIPS.cols)).toEqual(['r', 'l', 't', 'b'])
    expect(turnedSides(sides, FLIPS.both)).toEqual(['t', 'b', 'l', 'r'])
    // to the left: the right side comes to lie on top
    expect(turnedSides(sides, FLIPS.left)).toEqual(['t', 'b', 'r', 'l'])
    expect(turnedSides(sides, FLIPS.right)).toEqual(['b', 't', 'l', 'r'])
    expect(turnedSides(sides, FLIPS.half)).toEqual(['r', 'l', 'b', 't'])
  })

  it('and its diagonals and centre line', () => {
    const none = { type: 0 }
    const look = {
      borderLeft: none,
      borderRight: none,
      borderTop: none,
      borderBottom: none,
      diagonalSlash: 2,
      diagonalBackSlash: 0,
      centerLine: 'VERTICAL',
    }
    expect(turnedLook(look, FLIPS.cols)).toMatchObject({ diagonalSlash: 0, diagonalBackSlash: 2 })
    expect(turnedLook(look, FLIPS.half)).toBeNull()
    expect(turnedLook(look, FLIPS.both)).toEqual({ centerLine: 'HORIZONTAL' })
  })
})

describe('the centre lines of a cell', () => {
  const LINES = ['NONE', 'VERTICAL', 'HORIZONTAL', 'CROSS']

  /** A table of four cells, each with a centre line of its own. */
  function crossed() {
    const { doc, at } = documentWithTable(2, 2)
    const editor = tableEditor(doc, at)
    LINES.forEach((centerLine, i) =>
      editor.wasm.setCellProperties(0, at.ppi, at.ci, i, { centerLine }),
    )
    const linesOf = (opened: HwpDocument) =>
      LINES.map((_, i) => {
        const cell = tableEditor(opened, at).wasm.getCellProperties(0, at.ppi, at.ci, i)
        return cell.centerLine ?? 'NONE'
      })
    return { doc, linesOf }
  }

  // Every one of them came back as VERTICAL from a .hwpx
  it('are the same in the file opened again, of either kind', () => {
    const { doc, linesOf } = crossed()
    expect(linesOf(doc)).toEqual(LINES)
    expect(linesOf(new HwpDocument(doc.exportHwp()))).toEqual(LINES)
    expect(linesOf(new HwpDocument(doc.exportHwpx()))).toEqual(LINES)
  })

  // Hangul 2024 writes VERTICAL for each, and tells them apart by the two attributes beside it. It
  // read a file with HORIZONTAL or CROSS in it as one without the line
  it('are written to a .hwpx the way Hangul writes them', async () => {
    const zip = await JSZip.loadAsync(crossed().doc.exportHwpx())
    const header = await zip.file('Contents/header.xml')!.async('string')
    const lines = [
      ...header.matchAll(
        /centerLine="([^"]*)" breakCellSeparateLine="(\d)"[^>]*>\s*<hh:slash[^>]*Crooked="(\d)"/g,
      ),
    ]
      .map(([, center, across, down]) => `${center} ${down} ${across}`)
      .filter((line) => !line.startsWith('NONE'))
    expect(lines.sort()).toEqual(['VERTICAL 0 1', 'VERTICAL 3 0', 'VERTICAL 3 1'])
  })
})
