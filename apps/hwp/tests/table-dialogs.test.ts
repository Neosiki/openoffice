// @vitest-environment jsdom
/**
 * The dialogs of the table commands (studio-plugin/table-dialogs.mjs, table-look-dialog.mjs,
 * table-props-dialog.mjs) on the real engine: what they open with, the access letters and the keys
 * of Hancom Hangul 2024, and what they leave in the document.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import init from '@rhwp/core'
import { ModalDialog } from './dialog-shell'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
  // jsdom lays nothing out; a field is seen when its tab is the open one
  Element.prototype.checkVisibility = function (this: Element) {
    const panel = this.closest('.ieum-panel')
    return !panel || panel.classList.contains('active')
  }
})

afterEach(() => {
  while (dialog()) key('Escape')
})

function editorOn(rows = 3, cols = 3): TableEditor {
  const { doc, at } = documentWithTable(rows, cols)
  return tableEditor(doc, at, { ModalDialog })
}

/** The dialog on top, or null. */
const dialog = () => [...document.querySelectorAll<HTMLElement>('.dialog-wrap')].at(-1) ?? null
const title = () => dialog()?.querySelector('.dialog-title')?.textContent
const focused = () => document.activeElement as HTMLInputElement

const key = (name: string, init: KeyboardEventInit = {}) =>
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }),
  )
/** Alt and a letter, told by where the key is as a Korean input method hides what it types. */
const alt = (letters: string) => {
  for (const letter of letters) {
    const code = /\d/.test(letter) ? `Digit${letter}` : `Key${letter}`
    key('ㅁ', { altKey: true, code })
  }
}
const type = (value: string) => {
  focused().value = value
  focused().dispatchEvent(new Event('input', { bubbles: true }))
  focused().dispatchEvent(new Event('change', { bubbles: true }))
}
const openTab = (name: string) => {
  const tab = [...dialog()!.querySelectorAll<HTMLElement>('.dialog-tab')].find(
    (one) => one.textContent === name,
  )
  tab!.click()
  dialog()!
    .querySelector<HTMLElement>('.ieum-panel.active input, .ieum-panel.active select')!
    .focus()
}
/** The cell properties of a place. */
const cellProps = (editor: TableEditor, row: number, col: number) => {
  const { cellIdx } = editor.cells().find((cell) => cell.row === row && cell.col === col)!
  const { sectionIndex, parentParaIndex, controlIndex } = editor.pos
  return editor.wasm.getCellProperties(sectionIndex, parentParaIndex, controlIndex, cellIdx)
}

describe('셀 나누기', () => {
  it('opens on the number of rows, and Enter splits', () => {
    const editor = editorOn()
    editor.go(1, 1)
    editor.run('table:cell-split')
    expect(title()).toBe('Split Cells')
    expect(focused().type).toBe('number')
    expect(focused().value).toBe('2')
    type('3')
    key('Enter')
    expect(dialog()).toBeNull()
    expect(editor.cells()).toHaveLength(11)
    expect(editor.rows()).toHaveLength(5)
  })

  it('keeps one of rows and columns on, and merges first only what makes a rectangle', () => {
    const editor = editorOn()
    editor.go(1, 1)
    editor.run('table:cell-split')
    const [rows, cols, equal, merge] = [
      ...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ]
    expect([rows.checked, cols.checked, merge.disabled]).toEqual([true, false, true])
    alt('R')
    // the last one off puts the other on; without rows there is no height to share
    expect([rows.checked, cols.checked, equal.disabled]).toEqual([false, true, true])
    key('Escape')
    editor.select([0, 0], [1, 1])
    editor.run('table:cell-split')
    alt('CRM')
    alt('D')
    expect(editor.grid()).toBe('0,0(2×1) 0,1(2×1) 0,2 1,2 2,0 2,1 2,2')
  })
})

describe('줄/칸 추가하기 and 줄/칸 지우기', () => {
  it('put lines in on the side of the letter, as many as typed', () => {
    const editor = editorOn(2, 2).fill()
    editor.go(1, 1)
    editor.run('table:insert-row-col')
    // 왼쪽에 칸 is what Hangul's opens with
    expect(dialog()!.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value).toBe(
      'left',
    )
    type('2')
    alt('B')
    alt('D')
    expect(editor.texts()).toEqual([
      ['r0c0', 'r0c1'],
      ['r1c0', 'r1c1'],
      ['', ''],
      ['', ''],
    ])
  })

  it('take columns out unless rows are chosen', () => {
    const editor = editorOn(3, 3).fill()
    editor.go(1, 1)
    editor.run('table:delete-row-col')
    // the choice has the focus, and Enter confirms from it
    key('Enter')
    expect(dialog()).toBeNull()
    expect(editor.texts()[0]).toEqual(['r0c0', 'r0c2'])
    editor.run('table:delete-row-col')
    alt('RD')
    expect(editor.texts()).toEqual([
      ['r1c0', 'r1c2'],
      ['r2c0', 'r2c2'],
    ])
  })
})

describe('Delete on whole rows or columns', () => {
  it('asks first, and Enter keeps the rows', () => {
    const editor = editorOn(3, 2).fill()
    let cleared = 0
    Object.assign(editor.ih, { clearSelectedCellBlock: () => (cleared += 1) > 0 })
    editor.select([1, 0], [1, 1])
    editor.press('del')
    expect(title()).toBe('Delete Whole Rows')
    expect(cleared).toBe(0)
    focused().click()
    expect([cleared, editor.rows().length, dialog()]).toEqual([1, 3, null])

    editor.press('del')
    alt('N')
    expect(dialog()).toBeNull()
    expect(editor.texts()).toEqual([
      ['r0c0', 'r0c1'],
      ['r2c0', 'r2c1'],
    ])
  })

  it('empties part of a row, or the whole table, without asking', () => {
    const editor = editorOn(3, 3)
    let cleared = 0
    Object.assign(editor.ih, { clearSelectedCellBlock: () => (cleared += 1) > 0 })
    editor.select([1, 0], [1, 1])
    editor.press('del')
    editor.select([0, 0], [2, 2])
    editor.press('del')
    expect([cleared, dialog()]).toEqual([2, null])
    // in a table of one column every cell is a whole row, as in Hangul
    const narrow = editorOn(3, 1)
    narrow.select([1, 0], [1, 0])
    narrow.press('del')
    expect(title()).toBe('Delete Whole Rows')
  })
})

describe('셀 테두리/배경', () => {
  it('draws the chosen line on the pressed edges, in the cells or over them as one', () => {
    for (const id of ['ieum:cell-border-each', 'ieum:cell-border-one']) {
      const editor = editorOn()
      editor.select([0, 0], [1, 1])
      const was = cellProps(editor, 0, 0)
      editor.run(id)
      expect(title()).toBe('Cell Borders/Shading')
      alt('Y')
      type('2') // dashes
      alt('T')
      type('9') // 0.7 mm
      alt('LR') // the left and the right edge
      alt('D')
      expect(editor.undoCount).toBe(1)
      const dashes = { type: 2, width: 9 }
      const isOne = id.endsWith('one')
      const own = (row: number, col: number) =>
        editor.wasm.getCellOwnProperties(
          editor.pos.sectionIndex,
          editor.pos.parentParaIndex,
          editor.pos.controlIndex,
          editor.cells().find((cell) => cell.row === row && cell.col === col)!.cellIdx,
        )
      // as one the line lies over the cells, and their own stay
      expect(own(0, 0).borderLeft).toMatchObject(isOne ? was.borderLeft : dashes)
      expect(own(1, 1).borderRight).toMatchObject(isOne ? was.borderRight : dashes)
      // the line between them and the one above are not chosen
      expect(own(0, 0).borderRight).toMatchObject(was.borderRight)
      expect(own(0, 0).borderTop).toMatchObject(was.borderTop)
      if (isOne) expect(cellProps(editor, 0, 0).borderLeft).toMatchObject(dashes)
    }
  })

  it('is not opened as one for a block that is no rectangle, and says why', () => {
    const editor = editorOn(4, 3)
    editor.select([1, 1], [2, 1])
    editor.run('table:cell-merge')
    // B2:B3 lies over the lower edge of A2:C2
    editor.select([1, 0], [1, 2])
    editor.run('ieum:cell-border-one')
    expect(dialog()).toBeNull()
    expect(editor.said.at(-1)).toContain('no rectangle')
    editor.run('ieum:cell-border-each')
    expect(title()).toBe('Cell Borders/Shading')
  })
})

describe('표/셀 속성', () => {
  it('writes nothing when nothing was changed', () => {
    const editor = editorOn()
    editor.go(1, 1)
    const before = editor.doc.exportHwp()
    for (const place of ['cell', 'table'] as const) {
      if (place === 'table') editor.selectTable()
      editor.run('table:cell-props')
      expect(title()).toBe('Table/Cell Properties')
      alt('D')
      expect(dialog()).toBeNull()
    }
    expect(editor.undoCount).toBe(0)
    expect(Buffer.compare(editor.doc.exportHwp(), before)).toBe(0)
  })

  it('changes only what was changed, in every cell of the block', () => {
    const editor = editorOn()
    editor.select([0, 0], [1, 1])
    const was = cellProps(editor, 1, 1)
    editor.run('table:cell-props')
    // the tabs turn with Ctrl+PageUp and PageDown, round the end
    key('PageUp', { ctrlKey: true })
    expect(dialog()!.querySelector('.dialog-tab.active')?.textContent).toBe('Cell')
    alt('CH')
    type('20')
    alt('3')
    alt('D')
    expect(editor.undoCount).toBe(1)
    // 20 mm, the fraction cut off as in Hangul
    const now = cellProps(editor, 1, 1)
    expect(now).toMatchObject({ height: 5669, verticalAlign: 2, width: was.width })
    expect(now.paddingLeft).toBe(was.paddingLeft)
    const { height, verticalAlign } = was
    expect(cellProps(editor, 2, 2)).toMatchObject({ height, verticalAlign })
  })

  it('clears a filled table from inside a cell, with the cells that had its fill', () => {
    // a black table whose cells are black too, but for a grey one: what 표/셀 속성 has to be able
    // to clear (decision 0086)
    const editor = editorOn(2, 2)
    const { parentParaIndex: ppi, controlIndex: ci } = editor.pos
    const black = { fillType: 'solid', fillColor: '#000000', patternType: -1 }
    editor.wasm.setTableProperties(0, ppi, ci, black)
    for (let i = 0; i < 4; i += 1) editor.wasm.setCellProperties(0, ppi, ci, i, black)
    editor.wasm.setCellProperties(0, ppi, ci, 3, { ...black, fillColor: '#808080' })
    const fills = () => [
      editor.wasm.getTableProperties(0, ppi, ci).fillType,
      ...[0, 1, 2, 3].map((i) => editor.wasm.getCellOwnProperties(0, ppi, ci, i).fillType),
    ]
    expect(fills()).toEqual(Array(5).fill('solid'))
    editor.go(0, 1)
    editor.run('table:cell-props')
    const tabs = [...dialog()!.querySelectorAll('.dialog-tab')].map((tab) => tab.textContent)
    expect(tabs).toEqual(['General', 'Margins/Caption', 'Borders', 'Shading', 'Table', 'Cell'])
    openTab('Shading')
    alt('V')
    alt('D')
    expect(fills()).toEqual(['none', 'none', 'none', 'none', 'solid'])
    expect(editor.undoCount).toBe(1)
  })

  it('gives the table a border of its own, and leaves the cells theirs', () => {
    const editor = editorOn(2, 2)
    const { parentParaIndex: ppi, controlIndex: ci } = editor.pos
    const cellLines = () =>
      editor.cells().map(({ cellIdx }) => {
        const { borderLeft, borderTop } = editor.wasm.getCellOwnProperties(0, ppi, ci, cellIdx)
        return [borderLeft, borderTop]
      })
    const before = cellLines()
    editor.selectTable()
    editor.run('ieum:table-border-each')
    expect(dialog()!.querySelector('.dialog-tab.active')?.textContent).toBe('Borders')
    // a width for all four edges
    const width = [...dialog()!.querySelectorAll<HTMLSelectElement>('.ieum-panel.active select')][1]
    width.focus()
    width.value = '9'
    width.dispatchEvent(new Event('change', { bubbles: true }))
    alt('A')
    alt('D')
    expect(editor.wasm.getTableProperties(0, ppi, ci).borderTop).toMatchObject({ width: 9 })
    expect(cellLines()).toEqual(before)
  })

  it('makes title cells only of cells chosen from the first row on', () => {
    const editor = editorOn()
    const isOff = () => {
      editor.run('table:cell-props')
      const label = [...dialog()!.querySelectorAll('label')].find((one) =>
        one.textContent?.startsWith('Title cell'),
      )
      const { disabled } = label!.querySelector('input')!
      key('Escape')
      return disabled
    }
    editor.go(1, 1)
    expect(isOff()).toBe(true)
    editor.select([0, 0], [1, 1])
    expect(isOff()).toBe(false)
  })
})

describe('표 뒤집기', () => {
  it('turns the table the way of the digit', () => {
    const editor = editorOn(2, 3).fill()
    editor.go(0, 0)
    editor.run('ieum:table-transpose')
    expect(title()).toBe('Flip Table')
    alt('6')
    alt('D')
    expect(editor.texts()).toEqual([
      ['r1c0', 'r0c0'],
      ['r1c1', 'r0c1'],
      ['r1c2', 'r0c2'],
    ])
  })
})
