/**
 * Web-table paste layout: tables from websites, spreadsheets and other word
 * processors keep their lines, column widths and cell padding on screen and in
 * the saved .docx.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import {
  DOMParser as PmDOMParser,
  Fragment,
  Slice,
  type Node as PmNodeType,
} from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { dropPoint } from '@tiptap/pm/transform'
import { parseDocx, saveDocx, type TableModel } from '@genoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/renderer/editor/convert'
import { editorExtensions } from '../src/renderer/editor/extensions'
import {
  markPastedTables,
  normalizeWebTableLayout,
  readWebCellMarker,
  readWebTableMarker,
} from '../src/renderer/editor/paste-web-table'
import {
  EXCEL_TABLE,
  GOOGLE_DOCS_TABLE,
  HANGUL_TABLE,
  RULED_SITE_TABLE,
  SHEETS_TABLE,
  SITE_TABLE,
  WORD_TABLE,
} from './fixtures/web-tables'

// jsdom has no ClipboardEvent; the paste path only needs an Event shell
class FakeClipboardEvent extends Event {
  clipboardData = null
}
;(globalThis as Record<string, unknown>).ClipboardEvent = FakeClipboardEvent

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function makeEditor(content?: unknown): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: (content ?? { type: 'doc', content: [{ type: 'docParagraph' }] }) as never,
  })
  editors.push(editor)
  return editor
}

const parseInto = (editor: Editor, html: string): PmNodeType =>
  PmDOMParser.fromSchema(editor.schema).parse(
    new window.DOMParser().parseFromString(html, 'text/html').body,
  )

function tablesOf(doc: PmNodeType): PmNodeType[] {
  const tables: PmNodeType[] = []
  doc.descendants((node) => {
    if (node.type.name === 'docTable') tables.push(node)
    return true
  })
  return tables
}

/** the first table as the document takes it */
function pasted(html: string): PmNodeType {
  const table = tablesOf(parseInto(makeEditor(), normalizeWebTableLayout(html)))[0]
  if (!table) throw new Error('no table')
  return table
}

const cellAt = (table: PmNodeType, row: number, column: number) => table.child(row).child(column)

/** paste into a document, save it as .docx and open that file again */
async function saved(html: string): Promise<{ table: TableModel; xml: string }> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/><w:p/>' }))
  const editor = makeEditor(blocksToPmDoc(parsed.blocks))
  editor.view.pasteHTML(normalizeWebTableLayout(html))
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const again = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
  const block = again.blocks.find((candidate) => candidate.type === 'table')
  if (!block?.table) throw new Error('no table in the saved file')
  return { table: block.table, xml: block.originalXml ?? '' }
}

const line = (szEighths: number, color: string, style = 'single') => ({ style, szEighths, color })
const NONE = { style: 'none' }
const allEdges = (border: object) => ({
  top: border,
  right: border,
  bottom: border,
  left: border,
  insideH: border,
  insideV: border,
})

describe('where tables come from', () => {
  it('Word: one shared grid from cells that each leave out the neighbor’s side', () => {
    const table = pasted(WORD_TABLE)
    expect(table.attrs.borders).toEqual(allEdges(line(8, 'auto')))
    expect(cellAt(table, 0, 0).attrs.borders).toBeNull()
    expect(table.attrs.cellMar).toEqual({ top: 0, right: 108, bottom: 0, left: 108 })
    expect(table.attrs.colWidthsPct).toEqual([25, 75])
    expect(table.attrs.widthPx).toBe(480)
    expect(cellAt(table, 1, 1).attrs.colwidth).toEqual([360])
  })

  it('Excel: lines and padding from the classes in its style block', () => {
    const table = pasted(EXCEL_TABLE)
    // only the first row has lines: those above and below it are the table's
    expect(table.attrs.borders).toEqual({
      ...allEdges(NONE),
      top: line(4, 'auto'),
      insideH: line(4, 'auto'),
    })
    expect(cellAt(table, 0, 0).attrs.borders).toEqual({
      right: line(4, 'auto'),
      left: line(4, 'auto'),
    })
    expect(cellAt(table, 1, 0).attrs.borders).toBeNull()
    expect(table.attrs.cellMar).toEqual({ top: 15, right: 15, left: 15 })
    expect(table.attrs.colWidthsPct).toEqual([60, 40])
  })

  it('Google Sheets: the border attribute is a thin grid, its zero width is ignored', () => {
    const table = pasted(SHEETS_TABLE)
    expect(table.attrs.borders).toMatchObject({
      insideH: line(6, 'auto'),
      insideV: line(6, 'auto'),
    })
    expect(table.attrs.cellMar).toEqual({ top: 30, right: 45, bottom: 30, left: 45 })
    expect(table.attrs.colWidthsPct).toEqual([33.33, 66.67])
    expect(table.attrs.widthPx).toBe(300)
  })

  it('Google Docs: points, and a width that fills the page', () => {
    const table = pasted(GOOGLE_DOCS_TABLE)
    expect(table.attrs.borders).toEqual(allEdges(line(8, '000000')))
    expect(table.attrs.cellMar).toEqual({ top: 100, right: 100, bottom: 100, left: 100 })
    expect(table.attrs.widthPx).toBeNull()
  })

  it('Hangul: each side with a line of its own', () => {
    const table = pasted(HANGUL_TABLE)
    expect(table.attrs.borders).toMatchObject({
      top: line(9, '000000'),
      bottom: line(9, '000000'),
      insideH: line(3, '000000'),
      insideV: line(3, '000000'),
    })
    expect(table.attrs.colWidthsPct).toEqual([40, 60])
  })

  it('a site table: colors, percentages and em padding', () => {
    const table = pasted(SITE_TABLE)
    expect(table.attrs.borders).toEqual(allEdges(line(6, 'A2A9B1')))
    expect(table.attrs.colWidthsPct).toEqual([25, 75])
    expect(table.attrs.widthPx).toBe(400)
    // .2em .4em of 14px
    expect(table.attrs.cellMar).toEqual({ top: 42, right: 84, bottom: 42, left: 84 })
  })

  it('a ruled site table stays ruled: no vertical lines appear', () => {
    const table = pasted(RULED_SITE_TABLE)
    expect(table.attrs.borders).toMatchObject({ insideV: NONE, left: NONE, right: NONE, top: NONE })
    // a heavy line below the header, light ones below the rest
    expect(cellAt(table, 0, 0).attrs.borders).toEqual({ bottom: line(12, '222222') })
    expect(cellAt(table, 1, 0).attrs.borders).toEqual({
      top: line(12, '222222'),
      bottom: line(6, 'E0E0E0'),
    })
    expect(table.attrs.borders).toMatchObject({ bottom: line(6, 'E0E0E0') })
  })
})

describe('merged and nested tables', () => {
  const td = 'style="border:1px solid #000"'

  it('puts merged cells on the right columns', () => {
    const table = pasted(
      `<table style="width:400px"><colgroup><col width="100"><col width="200"><col width="100"></colgroup>
      <tr><td ${td} colspan="2">a</td><td ${td} rowspan="2">b</td></tr>
      <tr><td ${td}>c</td><td ${td}>d</td></tr></table>`,
    )
    expect(table.attrs.colWidthsPct).toEqual([25, 50, 25])
    expect(cellAt(table, 0, 0).attrs).toMatchObject({ colspan: 2, colwidth: [100, 200] })
    expect(cellAt(table, 0, 1).attrs).toMatchObject({ rowspan: 2, colwidth: [100] })
    expect(cellAt(table, 1, 1).attrs.colwidth).toEqual([200])
    expect(table.attrs.borders).toEqual(allEdges(line(6, '000000')))
    // it reaches the bottom frame from the first row
    expect(cellAt(table, 0, 1).attrs.borders).toEqual({ bottom: line(6, '000000') })
  })

  it('reads the same cells and text out of a nested table as before', () => {
    const html = `<table><tr><td ${td}>out <table><tr><td>in1</td><td ${td}>in2</td></tr></table></td><td>x</td></tr></table>`
    const shape = (source: string) => {
      const strip = (node: PmNode): unknown => ({
        type: node.type,
        text: node.text,
        content: node.content?.map(strip),
      })
      return strip(parseInto(makeEditor(), source).toJSON() as PmNode)
    }
    expect(shape(normalizeWebTableLayout(html))).toEqual(shape(html))
  })

  it.each([
    ['rowspan past the end', '<td rowspan="60000">a</td><td>b</td>'],
    ['rowspan to the end', '<td rowspan="0">a</td><td>b</td>'],
    ['huge colspan', '<td colspan="1000">a</td><td>b</td>'],
    ['nonsense spans', '<td colspan="-3" rowspan="x">a</td><td>b</td>'],
  ])('survives a %s', (_name, cells) => {
    const html = `<table border="1"><tr>${cells}</tr><tr><td>c</td></tr></table>`
    expect(normalizeWebTableLayout(html)).toContain('data-iu-tbl')
  })
})

describe('odd CSS', () => {
  const borders = (css: string) =>
    pasted(`<table><tr><td style="${css}">a</td><td style="${css}">b</td></tr></table>`).attrs
      .borders
  const cellMar = (css: string) =>
    pasted(`<table><tr><td style="${css}">a</td><td style="${css}">b</td></tr></table>`).attrs
      .cellMar

  it('knows the width keywords and the default width', () => {
    expect(borders('border:thin solid red').top).toEqual(line(6, 'FF0000'))
    expect(borders('border:thick double #abc').top).toEqual(line(30, 'AABBCC', 'double'))
    expect(borders('border-style:solid').top).toEqual(line(18, 'auto'))
    expect(borders('border:.1em dotted black').top).toEqual(line(10, '000000', 'dotted'))
  })

  it('blends a see-through line with the paper', () => {
    expect(borders('border:1px solid rgba(0, 0, 0, 0.12)').top).toEqual(line(6, 'E0E0E0'))
  })

  it.each([
    'border:0 solid #000',
    'border:none',
    'border:1px hidden #000',
    'border:1px solid transparent',
    'border:1px solid rgba(0, 0, 0, 0)',
    'border-width:1px',
    'border:calc(1px + 1em) banana',
    'border:-2px solid #000',
  ])('leaves a table without a visible line as it was: %s', (css) => {
    expect(borders(css)).toBeNull()
  })

  it('caps enormous lines and padding, and drops what is not a length', () => {
    expect(borders('border:9000px solid #000').top).toEqual(line(96, '000000'))
    expect(cellMar('padding:99999px')).toEqual({ top: 1440, right: 1440, bottom: 1440, left: 1440 })
    expect(cellMar('padding:-5px')).toBeNull()
    expect(cellMar('padding:10%')).toBeNull()
    expect(cellMar('padding:calc(1px + 2px)')).toBeNull()
  })

  it.each(['-50px', '0', 'auto', 'calc(100% - 3px)', '3px', '1e999px', '200%', '99999px'])(
    'ignores a table width of %s',
    (width) => {
      const table = pasted(
        `<table style="width:${width}"><tr><td width="25%">a</td><td width="75%">b</td></tr></table>`,
      )
      expect(table.attrs.widthPx).toBeNull()
      expect(table.attrs.colWidthsPct).toEqual([25, 75])
      expect(cellAt(table, 0, 0).attrs.colwidth).toBeNull()
    },
  )

  it('shares out the columns that have no width, and gives up when it cannot', () => {
    const widths = (table: string, a: string, b: string) =>
      pasted(`<table ${table}><tr><td ${a}>a</td><td ${b}>b</td></tr></table>`).attrs.colWidthsPct
    expect(widths('width="400"', 'width="100"', '')).toEqual([25, 75])
    expect(widths('', 'width="30%"', '')).toEqual([30, 70])
    expect(widths('', 'width="100"', '')).toBeNull()
    expect(widths('', '', '')).toBeNull()
  })
})

describe('markers are not trusted', () => {
  const element = (tag: string, name: string, value: string) => {
    const made = document.createElement(tag)
    made.setAttribute(name, value)
    return made
  }

  it('drops markers the source brought along', () => {
    const html = normalizeWebTableLayout(
      `<table data-iu-tbl='{"widthPx":10}'><tr><td data-iu-cell='{"colwidth":[5]}'>a</td><td>b</td></tr></table>`,
    )
    expect(html).not.toContain('data-iu-')
  })

  it.each(['not json', '[]', '7', 'null', '{"borders":[],"cellMar":4,"colWidthsPct":[0]}'])(
    'reads nothing out of %s',
    (value) => {
      expect(readWebTableMarker(element('table', 'data-iu-tbl', value))).toEqual({})
      expect(readWebCellMarker(element('td', 'data-iu-cell', value))).toEqual({})
    },
  )

  it('never passes on CSS or XML hidden in a value', () => {
    const evil = JSON.stringify({
      borders: {
        top: { style: 'single', szEighths: 8, color: '000;background:url(//x.test)' },
        left: { style: '"/><w:evil/>', szEighths: 8, color: '000000' },
        right: { style: 'single', szEighths: 1e9, color: '000000' },
        bottom: { style: 'single', szEighths: 8, color: '00FF00' },
      },
      cellMar: { top: '1;x:y', left: -4, right: 60 },
      widthPx: '100px',
      colwidth: ['1', 2],
    })
    const expected = {
      borders: { bottom: { style: 'single', szEighths: 8, color: '00FF00' } },
      cellMar: { right: 60 },
    }
    expect(readWebTableMarker(element('table', 'data-iu-tbl', evil))).toEqual(expected)
    expect(readWebCellMarker(element('td', 'data-iu-cell', evil))).toEqual(expected)
  })
})

describe('what must not change', () => {
  it('leaves our own tables and text without tables alone', () => {
    const own = '<table class="doc-table" style="border:1px solid red"><tr><td>x</td></tr></table>'
    expect(normalizeWebTableLayout(own)).toBe(own)
    expect(normalizeWebTableLayout('<p>plain</p>')).toBe('<p>plain</p>')
  })

  it('a table that declares nothing gets no attributes', () => {
    const html = '<table><tr><td>a</td><td>b</td></tr></table>'
    const editor = makeEditor()
    expect(parseInto(editor, normalizeWebTableLayout(html)).toJSON()).toEqual(
      parseInto(editor, html).toJSON(),
    )
  })

  it('one undo takes the pasted table away', () => {
    const editor = makeEditor()
    editor.view.pasteHTML(normalizeWebTableLayout(WORD_TABLE))
    expect(tablesOf(editor.state.doc)).toHaveLength(1)
    editor.commands.undo()
    expect(tablesOf(editor.state.doc)).toHaveLength(0)
  })
})

describe('saved as .docx and opened again', () => {
  it('keeps the grid, widths and padding of a Word table', async () => {
    const { table } = await saved(WORD_TABLE)
    expect(table.borders).toMatchObject(allEdges(line(8, 'auto')))
    expect(table.colWidthsTwips).toEqual([1800, 5400])
    expect(table.cellMarTwips).toMatchObject({ top: 0, right: 108, bottom: 0, left: 108 })
  })

  it('keeps a ruled table without vertical lines', async () => {
    const { table } = await saved(RULED_SITE_TABLE)
    expect(table.borders?.insideV?.style).toBe('none')
    expect(table.rows[0]![0]!.borders?.bottom).toMatchObject(line(12, '222222'))
    expect(table.rows[2]![0]!.borders?.bottom ?? table.borders?.bottom).toMatchObject(
      line(6, 'E0E0E0'),
    )
  })

  it('still draws the default grid for a table that declares nothing', async () => {
    const { table } = await saved('<table><tr><td>a</td><td>b</td></tr></table>')
    expect(table.borders?.insideV?.style).toBe('single')
  })
})

describe('pasted into a table that is there already', () => {
  // the paste lane as App.tsx wires it, against the lane without this file
  const withLayout = (html: string, view: Editor['view']) =>
    markPastedTables(html, true, view.state)
  const asBefore = (html: string) => html

  const BODY =
    '<w:p/><w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>' +
    '<w:top w:val="double" w:sz="12" w:space="0" w:color="FF0000"/><w:insideV w:val="dotted" w:sz="4" w:space="0" w:color="00FF00"/></w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="200" w:type="dxa"/><w:right w:w="200" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    '<w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="5000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
    [1, 2, 3]
      .map(
        (row) =>
          `<w:tr>${[1000, 5000, 3000].map((w, i) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>r${row}c${i + 1}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`,
      )
      .join('') +
    '</w:tbl><w:p/>'

  type Where = 'caret' | 'block'

  async function pasteInto(html: string, where: Where, lane: typeof withLayout | typeof asBefore) {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
    const editor = makeEditor(blocksToPmDoc(parsed.blocks))
    editor.setOptions({ editorProps: { transformPastedHTML: lane } })
    const before = editor.getJSON()
    const cells: number[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTableCell') cells.push(pos)
      return true
    })
    // the middle cell, or a block of two by two from it
    const selection =
      where === 'caret'
        ? TextSelection.near(editor.state.doc.resolve(cells[4]! + 2))
        : CellSelection.create(editor.state.doc, cells[4]!, cells[8]!)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    editor.view.pasteHTML(html)
    const after = editor.getJSON()
    const plan = pmDocToSavePlan(after as PmNode, parsed.blocks)
    const again = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    const xml = again.blocks.find((block) => block.type === 'table')?.originalXml ?? ''
    editor.commands.undo()
    return { before, after, undone: editor.getJSON(), xml }
  }

  const td = (text: string, more = '') =>
    `<td ${more} style="width:300px;border:3px solid #00f;padding:20px">${text}</td>`
  const cases: Array<[string, string]> = [
    ['one row of two cells', `<table><tr>${td('A')}${td('B')}</tr></table>`],
    ['one column', `<table><tr>${td('A')}</tr><tr>${td('B')}</tr></table>`],
    ['one cell in a table', `<table width="200"><tr>${td('A')}</tr></table>`],
    ['a block', WORD_TABLE],
    ['an Excel block', EXCEL_TABLE],
    [
      'merged cells',
      `<table><tr>${td('A', 'colspan="2"')}</tr><tr>${td('B')}${td('C')}</tr></table>`,
    ],
    [
      'a merged column',
      `<table><tr>${td('A', 'rowspan="2"')}${td('B')}</tr><tr>${td('C')}</tr></table>`,
    ],
    ['a table in a table', `<table><tr>${td(`x${SITE_TABLE}`)}${td('B')}</tr></table>`],
    ['text around a table', `<p>before</p>${WORD_TABLE}<p>after</p>`],
  ]

  for (const where of ['caret', 'block'] as const) {
    it.each(cases)(`changes nothing about the table's look (${where}): %s`, async (_name, html) => {
      const now = await pasteInto(html, where, withLayout)
      const then = await pasteInto(html, where, asBefore)
      expect(now.after).not.toEqual(now.before)
      expect(now.after).toEqual(then.after)
      expect(now.xml).toBe(then.xml)
      expect(now.undone).toEqual(now.before)
    })
  }

  it('keeps the widths, lines and padding of the table in the saved file', async () => {
    const { before, after, xml } = await pasteInto(EXCEL_TABLE, 'caret', withLayout)
    const tableIn = (doc: { content?: unknown }) =>
      (doc.content as PmNode[]).find((node) => node.type === 'docTable')!
    const own = tableIn(before).content![0]!.content!.map((cell) => cell.attrs!.colwidth)
    expect(tableIn(after).attrs).toEqual(tableIn(before).attrs)
    for (const row of tableIn(after).content!)
      row.content!.forEach((cell, column) => {
        expect([null, JSON.stringify(own[column])]).toContain(
          cell.attrs!.colwidth && JSON.stringify(cell.attrs!.colwidth),
        )
        expect(cell.attrs).toMatchObject({ borders: null, cellMar: null })
      })
    const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]))
    const total = grid.reduce((sum, width) => sum + width, 0)
    expect(grid.map((width) => Math.round((width / total) * 9))).toEqual([1, 5, 3])
    expect(xml).toContain('<w:top w:val="double" w:sz="12" w:space="0" w:color="FF0000"/>')
    expect(xml).toContain('<w:tblCellMar><w:left w:w="200"')
  })

  it('takes out markers the clipboard brought, also from another editor of this kind', async () => {
    const html = `<table data-pm-slice="1 1 []"><tr><td data-iu-cell='{"colwidth":[300],"borders":{"top":{"style":"single","szEighths":8,"color":"FF0000"}}}'>A</td><td>B</td></tr></table>`
    const { after } = await pasteInto(html, 'caret', (source, view) =>
      markPastedTables(source, false, view.state),
    )
    expect(JSON.stringify(after)).not.toContain('"colwidth":[300')
    expect(JSON.stringify(after)).not.toContain('"FF0000","style":"single"')
  })

  it('the editor hands its state to the paste lane', () => {
    const app = readFileSync(resolve(__dirname, '../src/renderer/App.tsx'), 'utf8')
    // ProseMirror calls transformPastedHTML(html, view)
    expect(app).toContain('transformPastedHTML: cleanPastedHtml,')
    expect(app).toMatch(/function cleanPastedHtml\(html: string, view\?: Editor\['view'\]\)/)
    expect(app).toContain('markPastedTables(cleaned, foreign, view?.state)')
  })

  it('a table pasted over a whole selected table is a new one and keeps its look', () => {
    const editor = makeEditor()
    editor.setOptions({ editorProps: { transformPastedHTML: withLayout } })
    editor.view.pasteHTML(SITE_TABLE)
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTable') at = pos
      return at < 0
    })
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)))
    editor.view.pasteHTML(WORD_TABLE)
    const [table, ...others] = tablesOf(editor.state.doc)
    expect(others).toHaveLength(0)
    expect(table!.attrs.borders).toEqual(allEdges(line(8, 'auto')))
  })

  it('a table dropped on a cell leaves the look of that table alone', () => {
    // a drop does not move the selection first, so the dropped table has its markers
    const editor = makeEditor()
    editor.view.pasteHTML(normalizeWebTableLayout(SITE_TABLE))
    const look = (doc: PmNodeType) => {
      const table = tablesOf(doc)[0]!
      const cells: unknown[] = []
      table.descendants((node) => {
        if (node.type.spec.tableRole === 'cell' || node.type.spec.tableRole === 'header_cell')
          cells.push([node.attrs.colwidth, node.attrs.borders, node.attrs.cellMar])
        return true
      })
      return [table.attrs, cells]
    }
    const before = look(editor.state.doc)
    let cell = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTableCell' && cell < 0) cell = pos
      return true
    })
    const dropped = tablesOf(parseInto(makeEditor(), normalizeWebTableLayout(WORD_TABLE)))[0]!
    // what prosemirror-view does on a drop
    const at = dropPoint(editor.state.doc, cell + 2, new Slice(Fragment.from(dropped), 0, 0))
    const pos = at ?? cell + 2
    editor.view.dispatch(editor.state.tr.replaceRangeWith(pos, pos, dropped))
    expect(look(editor.state.doc)).toEqual(before)
  })
})
