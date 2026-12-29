/**
 * The line a table treated as a character stands in goes with the table, and what is below with it.
 *
 * fixtures/table-line.hwp was made in Hangul Office 2024: a table under text of its own paragraph,
 * one over a floating table of the same paragraph, two beside each other. table-caption-line.hwp has
 * one with a caption over it and one with a caption under it. What is expected of the lines was
 * measured there on 2026-12-26 and 27: the same keys pressed, the file saved and its lines read.
 *
 * The engine dropped every line of the paragraph when a cell got another height: the text above the
 * table was gone from the page and the table stood in its place (rhwp patch 0112). A table that
 * grew by several lines at once could keep it busy until its stack ran out (0111). A row that had
 * got lower line by line sprang back when the last letter of its cell was deleted (0113). The line of
 * a table with a caption never moved, and the text below ran off the page (0114).
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { agentPlugin, type AgentPluginHost } from '../studio-plugin/agent-plugin.mjs'
import { type TableEditor, type TablePlace, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const fixture = (name: string) =>
  new HwpDocument(readFileSync(join(import.meta.dirname, 'fixtures', name)))

const UNDER_TEXT: TablePlace = { ppi: 0, ci: 2 }
const OVER_A_FLOAT: TablePlace = { ppi: 2, ci: 0 }
const LEFT: TablePlace = { ppi: 4, ci: 0 }
const RIGHT: TablePlace = { ppi: 4, ci: 1 }

const open = (at: TablePlace) => tableEditor(fixture('table-line.hwp'), at)

/** Every line of the body as the file stores it: how far down it is, and how tall. */
const linesOf = (doc: HwpDocument): string[] =>
  Array.from({ length: doc.getParagraphCount(0) }, (_, para) =>
    JSON.parse(doc.getParagraphLineSegs(0, para))
      .map((line: { vpos: number; lineHeight: number }) => `${line.vpos}+${line.lineHeight}`)
      .join(' '),
  )

const AS_MADE = [
  '0+1000 1600+8912',
  '11112+1000',
  '12712+2848',
  '23842+1000',
  '25442+7412',
  '33454+1000',
  '35054+1000',
]

/** Makes the first row taller, as Ctrl+Down does with its first cell chosen. */
function growFirstRow(editor: TableEditor, times: number, key = 'ctrl+down') {
  editor.select([0, 0], [0, 0])
  for (let i = 0; i < times; i += 1) editor.press(key)
}

/** The lines are the file's, to a rounding or two of a row's height. */
function expectLines(doc: HwpDocument, expected: string[]) {
  const read = (line: string) => line.split(/[ +]/).map(Number)
  const now = linesOf(doc)
  expect(now).toHaveLength(expected.length)
  now.forEach((line, para) => {
    const [is, was] = [read(line), read(expected[para]!)]
    expect(is).toHaveLength(was.length)
    is.forEach((value, i) => expect(Math.abs(value - was[i]!), `${para}: ${line}`).toBeLessThan(15))
  })
  // and so it is in the file
  expect(linesOf(new HwpDocument(doc.exportHwp()))).toEqual(now)
}

/** How far down the page a text is drawn, or null when it is not. */
function topOf(doc: HwpDocument, text: string) {
  const { runs } = JSON.parse(doc.getPageTextLayout(0)) as { runs: { text: string; y: number }[] }
  return runs.find((run) => run.text.includes(text))?.y ?? null
}

describe('the line of a table under text of its paragraph', () => {
  it('is the one that gets taller, and the text stays where it is', () => {
    const editor = open(UNDER_TEXT)
    expect(linesOf(editor.doc)).toEqual(AS_MADE)
    const above = topOf(editor.doc, '별지')
    expect(above).not.toBeNull()
    growFirstRow(editor, 10)
    expectLines(editor.doc, [
      '0+1000 1600+11742',
      '13942+1000',
      '15542+2848',
      '26672+1000',
      '28272+7412',
      '36284+1000',
      '37884+1000',
    ])
    expect(topOf(editor.doc, '별지')).toBe(above)
    growFirstRow(editor, 10, 'ctrl+up')
    expectLines(editor.doc, AS_MADE)
    expect(topOf(editor.doc, '별지')).toBe(above)
  })

  it('goes with a height the AI gives a row', () => {
    const { doc } = open(UNDER_TEXT)
    const plugin = agentPlugin.activate({
      read: (fn: (d: HwpDocument) => unknown) => fn(doc),
      transaction: (_label: string, fn: (tx: never) => unknown) =>
        fn({ doc: () => doc, deferPagination: () => {} } as never),
      events: { on: () => 0 },
      automation: { registerCommand: () => {}, execute: () => ({ ok: false }) },
    } as unknown as AgentPluginHost)
    const above = topOf(doc, '별지')
    const row = Math.round((20 * 7200) / 25.4)
    expect(plugin.formatCells(1, [{ row: 1, col: 1 }], { heightMm: 20 })).toMatchObject({
      ok: true,
    })
    // it was 2782 tall
    const grown = row - 2782
    expectLines(doc, [
      `0+1000 1600+${8912 + grown}`,
      ...AS_MADE.slice(1).map((line) => {
        const [vpos, height] = line.split('+')
        return `${Number(vpos) + grown}+${height}`
      }),
    ])
    expect(topOf(doc, '별지')).toBe(above)
  })
})

describe('the line two tables stand in', () => {
  const grownTo = (height: number, by: number) => [
    ...AS_MADE.slice(0, 4),
    `25442+${height}`,
    `${33454 + by}+1000`,
    `${35054 + by}+1000`,
  ]

  it('goes with the taller one', () => {
    const editor = open(LEFT)
    growFirstRow(editor, 10)
    expectLines(editor.doc, grownTo(10242, 2830))
  })

  it('stays while the lower one grows beside it, and goes on with it from there', () => {
    const editor = open(RIGHT)
    growFirstRow(editor, 5)
    expectLines(editor.doc, AS_MADE)
    growFirstRow(editor, 7)
    expectLines(editor.doc, grownTo(8526, 1114))
  })

  it('is as tall as what is left of them when a row is taken out', () => {
    const editor = open(LEFT)
    editor.go(0, 0)
    expect(editor.run('table:delete-row')).toBe(true)
    expectLines(editor.doc, grownTo(5130, -2282))
  })

  it('goes down with each of the rows a tall cell lay across', () => {
    const editor = open(LEFT)
    const cell = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
    editor.doc.insertTextInCellByPath(0, 4, cell, 0, '여러 줄이 되는 글 '.repeat(8))
    editor.select([0, 0], [1, 0])
    expect(editor.run('table:cell-merge')).toBe(true)
    expect(Number(linesOf(editor.doc)[4]!.split('+')[1])).toBeGreaterThan(7412 + 3000)
    editor.select([0, 1], [1, 1])
    expect(editor.run('table:delete-row')).toBe(true)
    // the other one is the taller now
    expectLines(editor.doc, grownTo(5130, -2282))
  })

  it('stays when a row is put into the lower one', () => {
    const editor = open(RIGHT)
    editor.go(1, 0)
    expect(editor.run('ieum:table-insert-row-below')).toBe(true)
    expectLines(editor.doc, AS_MADE)
  })
})

describe('the line of a table with a caption', () => {
  const CAPTIONED = ['0+1000', '1600+9262', '11462+1000', '13062+6980', '20642+1000', '22242+1000']
  /** The lines once the one of a paragraph is taller by so much. */
  const grown = (para: number, by: number) =>
    CAPTIONED.map((line, i) => {
      const [vpos, height] = line.split('+').map(Number) as [number, number]
      return `${vpos + (i > para ? by : 0)}+${height + (i === para ? by : 0)}`
    })

  describe.each([
    { where: 'over it', para: 1 },
    { where: 'under it', para: 3 },
  ])('$where', ({ para }) => {
    const openCaptioned = () => tableEditor(fixture('table-caption-line.hwp'), { ppi: para, ci: 0 })

    it('goes with the height of a row', () => {
      const editor = openCaptioned()
      expect(linesOf(editor.doc)).toEqual(CAPTIONED)
      growFirstRow(editor, 10)
      expectLines(editor.doc, grown(para, 2830))
      growFirstRow(editor, 10, 'ctrl+up')
      expectLines(editor.doc, CAPTIONED)
    })

    it('goes with rows put in and taken out', () => {
      const editor = openCaptioned()
      editor.go(0, 0)
      editor.run('ieum:table-insert-row-below')
      editor.run('ieum:table-insert-row-below')
      expectLines(editor.doc, grown(para, 2 * 2282))
      editor.select([0, 0], [2, 0])
      editor.run('table:delete-row')
      expectLines(editor.doc, grown(para, -2282))
    })

    it('goes with what is written into a cell', () => {
      const { doc } = openCaptioned()
      const paragraph = (cellParaIndex: number) =>
        JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex }])
      for (let i = 0; i < 5; i += 1) doc.splitParagraphInCellByPath(0, para, paragraph(0), 0)
      expectLines(doc, grown(para, 7000))
      for (let i = 0; i < 5; i += 1) doc.mergeParagraphInCellByPath(0, para, paragraph(1))
      expectLines(doc, CAPTIONED)
    })
  })
})

describe('a table that gets wider or narrower', () => {
  it('comes up beside the text once it has room there', () => {
    const editor = open(UNDER_TEXT)
    editor.go(0, 1)
    editor.run('table:delete-col')
    expectLines(editor.doc, [
      '0+8912',
      '9512+1000',
      '11112+2848',
      '22242+1000',
      '23842+7412',
      '31854+1000',
      '33454+1000',
    ])
    editor.undo()
    expect(linesOf(editor.doc)).toEqual(AS_MADE)
  })

  it('goes to the next line when it has no more room beside another one', () => {
    const editor = open(RIGHT)
    editor.go(0, 1)
    editor.run('table:insert-col-right')
    expectLines(editor.doc, [
      ...AS_MADE.slice(0, 4),
      '25442+7412 33454+5130',
      '39184+1000',
      '40784+1000',
    ])
  })

  it('leaves what floats in its paragraph the room it has', () => {
    const editor = open(OVER_A_FLOAT)
    editor.go(0, 1)
    editor.run('table:insert-col-right')
    expectLines(editor.doc, AS_MADE)
  })
})

describe('the line of a table over a floating one of the same paragraph', () => {
  it('goes below the other once it has no more room above it, and up again', () => {
    const editor = open(OVER_A_FLOAT)
    growFirstRow(editor, 1)
    // 3131 do not go over a table that begins 3000 down: the line stands where that one ends
    expectLines(editor.doc, [
      ...AS_MADE.slice(0, 2),
      '23842+3131',
      '27573+1000',
      '29173+7412',
      '37185+1000',
      '38785+1000',
    ])
    growFirstRow(editor, 1, 'ctrl+up')
    expectLines(editor.doc, AS_MADE)
  })

  it('is as it was once what was pasted into the table is taken out again', () => {
    const editor = open(OVER_A_FLOAT)
    const { wasm, doc } = editor
    const path = JSON.stringify([{ controlIndex: 0, cellIndex: 1, cellParaIndex: 0 }])
    const html = ['하나', '둘', '셋', '넷'].map((text) => `<p>${text}</p>`).join('')
    wasm.pasteHtmlInCellByPath(0, 2, path, 0, html)
    expect(parseInt(linesOf(doc)[3]!, 10)).toBeGreaterThan(23842 + 3000)
    // the cells keep the heights they had for their own
    expect(editor.cells().map(({ height }) => height)).toEqual([2282, 2282])
    wasm.deleteRangeInCellByPath(0, 2, path, 0, 0, 3, 1)
    expectLines(doc, AS_MADE)
  })
})

describe('a row whose cell is emptied', () => {
  const CELL = JSON.stringify([{ controlIndex: 2, cellIndex: 0, cellParaIndex: 0 }])

  /** The file with something put into the emptied first cell of its first table, opened again. */
  function openWith(fill: (doc: HwpDocument) => void) {
    const doc = fixture('table-line.hwp')
    doc.deleteRangeInCellByPath(0, 0, CELL, 0, 0, 0, doc.getCellParagraphLengthByPath(0, 0, CELL))
    fill(doc)
    return new HwpDocument(doc.exportHwp())
  }

  const lineHeight = (doc: HwpDocument) => Number(linesOf(doc)[0]!.split('+').at(-1))

  it('gets lower with each line of its text, and stays so when the last letter goes', () => {
    const text = '표 안에 긴 글을 넣어 여러 줄이 되게 한다. '.repeat(4)
    const doc = openWith((made) => made.insertTextInCellByPath(0, 0, CELL, 0, text))
    let height = lineHeight(doc)
    expect(height).toBeGreaterThan(8912 + 3000)
    for (let left = text.length; left > 0; left -= 1) {
      doc.deleteTextInCellByPath(0, 0, CELL, left - 1, 1)
      expect(lineHeight(doc), `${left - 1} letters left`).toBeLessThanOrEqual(height)
      height = lineHeight(doc)
    }
    expectLines(doc, AS_MADE)
  })

  it('gets lower when the text goes all at once', () => {
    const text = '표 안에 긴 글을 넣어 여러 줄이 되게 한다. '.repeat(4)
    const doc = openWith((made) => made.insertTextInCellByPath(0, 0, CELL, 0, text))
    doc.deleteRangeInCellByPath(0, 0, CELL, 0, 0, 0, text.length)
    expectLines(doc, AS_MADE)
  })

  it('gets lower with each blank line', () => {
    const doc = openWith((made) => {
      for (let i = 0; i < 4; i += 1) made.splitParagraphInCellByPath(0, 0, CELL, 0)
    })
    expect(lineHeight(doc)).toBeGreaterThan(8912 + 3000)
    const second = JSON.stringify([{ controlIndex: 2, cellIndex: 0, cellParaIndex: 1 }])
    for (let i = 0; i < 4; i += 1) doc.mergeParagraphInCellByPath(0, 0, second)
    expectLines(doc, AS_MADE)
  })
})

describe('a table that grows by many lines at once', () => {
  // the cell that holds the inner table: fifteen paragraphs and the table itself
  const HOLDER = 9

  it('does not keep the engine busy for good', () => {
    const doc = fixture('nested-form.hwp')
    const last = doc.getCellParagraphCount(0, 2, 0, HOLDER) - 1
    const length = doc.getCellParagraphLength(0, 2, 0, HOLDER, last)
    doc.copySelectionInCell(0, 2, 0, HOLDER, 0, 0, last, length)
    const inner = [
      { controlIndex: 0, cellIndex: HOLDER, cellParaIndex: 3 },
      { controlIndex: 0, cellIndex: 23, cellParaIndex: 0 },
    ]
    // straight into the engine, without what cell-edits.mjs does around a paste
    expect(JSON.parse(doc.pasteInternalInCellByPath(0, 2, JSON.stringify(inner), 0))).toMatchObject(
      { ok: true },
    )
    expect(doc.pageCount()).toBe(3)
  })
})
