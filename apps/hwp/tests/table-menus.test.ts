// @vitest-environment jsdom
/**
 * The right-click menus of a table and the cell's address in the status bar (studio-plugin/
 * table-menus.mjs, context-menu.mjs, cell-address.mjs): what each menu has, its submenus and keys,
 * which cell a right click works on, and the address Hangul shows.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import init from '@rhwp/core'
import { addressAt, cellAddress, installCellAddress } from '../studio-plugin/cell-address.mjs'
import { contextMenuKey, fillContextMenu } from '../studio-plugin/context-menu.mjs'
import { hancomShiftClickCell } from '../studio-plugin/hancom-keys.mjs'
import { rightClickInTable, tableMenu } from '../studio-plugin/table-menus.mjs'
import { type TableEditor, documentWithTable, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

afterEach(() => document.body.replaceChildren())

interface Item {
  type: string
  commandId?: string
  label?: string
  items?: Item[]
}

/** Entries of others in the studio's own list: a memo, and what the menus have themselves. */
const own: Item[] = [
  { type: 'command', commandId: 'edit:cut' },
  { type: 'separator' },
  { type: 'command', commandId: 'ieum:memo-insert', label: '메모 넣기' },
]
const labels = (items: Item[]) =>
  items.map((item) => (item.type === 'separator' ? '-' : (item.label ?? item.commandId)))

describe('the menus of a table', () => {
  it('have the entries of a cell, with their submenus, in Korean and English', () => {
    const menu = tableMenu('caret', own, true) as Item[]
    expect(labels(menu)).toEqual([
      'edit:cut',
      'edit:copy',
      'edit:paste',
      'edit:format-copy',
      'edit:format-paste',
      '-',
      '문자표...',
      '-',
      '글자 모양...',
      '문단 모양...',
      '스타일...',
      '문단 번호 모양...',
      '-',
      '메모 넣기',
      '-',
      '표/셀 속성...',
      '셀 테두리/배경',
      '셀 나누기...',
      '줄/칸 추가하기...',
      '줄/칸 지우기...',
      '-',
      '쉬운 계산식',
      '계산식...',
      '-',
      '표 뒤집기...',
      'table:caption-toggle',
      'table:split',
      'table:attach',
      'table:delete',
    ])
    const borders = menu.find(({ label }) => label === '셀 테두리/배경')!
    expect(labels(borders.items!)).toEqual(['각 셀마다 적용...', '하나의 셀처럼 적용...'])
    const english = labels(tableMenu('caret', own, false) as Item[])
    expect(english).toContain('Split Cells...')
    expect(english).toHaveLength(menu.length)
  })

  it('have what works on a block, and on the table as an object', () => {
    const block = labels(tableMenu('block', own, false) as Item[])
    expect(block).toContain('table:cell-merge')
    expect(block).toContain('ieum:table-clear-cells')
    expect(block).not.toContain('table:split')
    const object = tableMenu('object', own, false) as Item[]
    expect(labels(object)).toContain('Order')
    const place = object.find(({ label }) => label === 'Text Wrapping')!
    expect(place.items).toHaveLength(5)
    expect(place.items![0]).toMatchObject({
      commandId: 'ieum:table-wrap',
      params: { mode: 'inline' },
    })
  })

  it('leave no empty group where nobody else has an entry', () => {
    for (const kind of ['caret', 'block', 'object']) {
      const menu = labels(tableMenu(kind, [], false) as Item[])
      expect(menu.at(0)).not.toBe('-')
      expect(menu.at(-1)).not.toBe('-')
      expect(menu.join(' ')).not.toContain('- -')
    }
  })
})

/** An open menu with the given items; `off` are the commands that cannot run. */
function openMenu(items: Item[], off: string[] = []) {
  const menu = document.createElement('div')
  menu.className = 'context-menu'
  document.body.append(menu)
  const close = vi.fn()
  const dispatch = vi.fn()
  fillContextMenu(menu, items, {
    registry: {
      get: (id: string) =>
        id === 'gone'
          ? undefined
          : { label: id, shortcutLabel: { merge: 'M', copy: 'Ctrl+C' }[id] },
    },
    dispatcher: { isEnabled: (id: string) => !off.includes(id), dispatch },
    printShortcut: (text: string) => text,
    close,
  })
  const press = (key: string, code = key) =>
    contextMenuKey(menu, new KeyboardEvent('keydown', { key, code, cancelable: true }))
  const at = () => [...menu.querySelectorAll('.ieum-at')].at(-1)?.firstChild?.textContent
  return { menu, close, dispatch, press, at }
}

const command = (commandId: string, more = {}): Item => ({ type: 'command', commandId, ...more })

describe('an open menu', () => {
  const items: Item[] = [
    command('copy'),
    command('gone'),
    command('paste'),
    { type: 'separator' },
    { type: 'menu', label: 'More', items: [command('sum', { params: { by: 1 } }), command('avg')] },
    command('merge'),
  ]

  it('goes from item to item with the arrows, past what is switched off', () => {
    const { press, at, menu } = openMenu(items, ['paste'])
    // a command the studio does not have is left out
    expect(menu.querySelectorAll('.md-item')).toHaveLength(5)
    press('ArrowDown')
    expect(at()).toBe('copy')
    press('ArrowDown')
    expect(at()).toBe('More')
    press('End')
    expect(at()).toBe('merge')
    press('ArrowDown')
    expect(at()).toBe('copy')
    press('ArrowUp')
    expect(at()).toBe('merge')
  })

  it('goes into a submenu and out of it, and Enter starts the item', () => {
    const { press, at, menu, close, dispatch } = openMenu(items)
    for (const key of ['Home', 'ArrowDown', 'ArrowDown', 'ArrowRight']) press(key)
    expect(menu.querySelector('.ieum-open')).not.toBeNull()
    expect(at()).toBe('sum')
    press('ArrowDown')
    expect(at()).toBe('avg')
    press('ArrowLeft')
    expect(menu.querySelector('.ieum-open')).toBeNull()
    expect(at()).toBe('More')
    press('Enter')
    press('Enter')
    expect(close).toHaveBeenCalled()
    expect(dispatch).toHaveBeenCalledWith('sum', { by: 1 })
  })

  it('starts an item by its letter, in a Korean input method too', () => {
    const { press, dispatch } = openMenu(items)
    press('ㅡ', 'KeyM')
    expect(dispatch).toHaveBeenCalledWith('merge', undefined)
  })

  it('takes every key but Escape, so that nothing is typed into the text', () => {
    const { press, dispatch } = openMenu(items)
    expect(press('q', 'KeyQ')).toBe(true)
    expect(press('Delete')).toBe(true)
    expect(press('Escape')).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter']) press(key)
    // in a submenu Escape goes back first
    expect(press('Escape')).toBe(true)
    expect(press('Escape')).toBe(false)
  })
})

/** An editor whose caret goes where it is clicked. */
function clickable(): TableEditor & { click(row: number, col: number): string } {
  const { doc, at } = documentWithTable(3, 3)
  const editor = tableEditor(doc, at)
  const placeOf = (row: number, col: number) => {
    const { cellIdx } = editor.cells().find((cell) => cell.row === row && cell.col === col)!
    const cellPath = [{ controlIndex: at.ci, cellIndex: cellIdx, cellParaIndex: 0 }]
    return { ...editor.pos, cellIndex: cellIdx, cellPath }
  }
  Object.assign(editor.ih.cursor, {
    moveToHit: () => {},
    hasSelection: () => false,
  })
  const click = (row: number, col: number) => {
    const hit = placeOf(row, col)
    Object.assign(editor.ih.cursor, { moveToHit: () => editor.go(row, col) })
    return rightClickInTable(editor.ih, hit) as string
  }
  return Object.defineProperties(Object.create(editor), { click: { value: click } })
}

describe('a right click in a table', () => {
  it('puts the caret into the cell that was clicked', () => {
    const editor = clickable()
    editor.go(0, 0)
    expect(editor.click(2, 1)).toBe('caret')
    expect(editor.where()).toBe('B3')
  })

  it('keeps a block it is on, and leaves one it is not on', () => {
    const editor = clickable()
    editor.select([0, 0], [1, 1])
    expect(editor.click(1, 0)).toBe('block')
    expect(editor.block).toMatchObject({ focus: { row: 1, col: 1 } })
    expect(editor.click(2, 2)).toBe('caret')
    expect(editor.block).toBeNull()
    expect(editor.where()).toBe('C3')
  })

  it('does not take a cell for the block that was left out of it', () => {
    const editor = clickable()
    editor.select([0, 0], [1, 1], ['1,0'])
    expect(editor.click(1, 0)).toBe('caret')
    expect(editor.block).toBeNull()
  })
})

describe('Shift+click in another cell', () => {
  const shiftClick = (
    editor: ReturnType<typeof clickable>,
    row: number,
    col: number,
    more = {},
  ) => {
    const { pos } = editor
    editor.go(row, col)
    const hit = editor.pos
    editor.go(...(cellOf(editor, pos) as [number, number]))
    Object.assign(editor.ih, { hitTestFromEvent: () => hit, textarea: { focus() {} } })
    const e = { shiftKey: true, button: 0, preventDefault: vi.fn(), ...more }
    return hancomShiftClickCell(editor.ih, e) as boolean
  }
  const cellOf = (editor: TableEditor, pos: Record<string, unknown>) => {
    const { row, col } = editor.cells()[pos.cellIndex as number]
    return [row, col]
  }

  it('makes a block from the caret’s cell to that one', () => {
    const editor = clickable()
    editor.go(2, 1)
    expect(shiftClick(editor, 0, 2)).toBe(true)
    expect(editor.block).toMatchObject({ anchor: { row: 2, col: 1 }, focus: { row: 0, col: 2 } })
    expect(editor.where()).toBe('C1 block')
  })

  it('selects text within a cell, and leaves other clicks alone', () => {
    const editor = clickable()
    editor.go(1, 1)
    expect(shiftClick(editor, 0, 0, { shiftKey: false })).toBe(false)
    expect(shiftClick(editor, 0, 0, { ctrlKey: true })).toBe(false)
    expect(editor.block).toBeNull()
  })
})

describe('the address of a cell', () => {
  it('has letters for the column', () => {
    expect([0, 25, 26, 51, 52, 701, 702].map((col) => cellAddress(0, col))).toEqual([
      'A1',
      'Z1',
      'AA1',
      'AZ1',
      'BA1',
      'ZZ1',
      'AAA1',
    ])
  })

  it('is the caret’s cell or the block from corner to corner, and nothing in a text box', () => {
    const { doc, at } = documentWithTable(3, 3)
    const editor = tableEditor(doc, at)
    editor.go(1, 2)
    expect(addressAt(editor.ih)).toBe('C2')
    editor.select([2, 1], [0, 0])
    expect(addressAt(editor.ih)).toBe('A1:B3')
    editor.select([1, 1], [1, 1])
    expect(addressAt(editor.ih)).toBe('B2')
    const box = tableEditor(doc, { ...at, isTextBox: true })
    expect(addressAt(box.ih)).toBeNull()
  })

  it('stands in the status bar while the caret is in a table', () => {
    document.body.innerHTML = '<div id="status-bar"><span id="sb-mode">수정</span></div>'
    const listeners = new Map<string, () => void>()
    const { doc, at } = documentWithTable(2, 2)
    const editor = tableEditor(doc, at)
    let ih: unknown = editor.ih
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    try {
      const events = { on: (name: string, run: () => void) => listeners.set(name, run) }
      installCellAddress(document, events, () => ih, 'ko')
      const item = document.getElementById('ieum-sb-cell')!
      expect(item.hidden).toBe(true)
      // parted from what stands before it, and only while it is there
      const divider = item.previousElementSibling as HTMLElement
      expect(divider.className).toBe('stb-divider')
      expect(divider.style.display).toBe('none')
      expect(divider.previousElementSibling?.id).toBe('sb-mode')
      editor.go(1, 1)
      listeners.get('cursor-rect-updated')!()
      expect(item.hidden).toBe(false)
      expect(item.textContent).toBe('셀: B2')
      expect(divider.style.display).toBe('')
      ih = { getCursorPosition: () => ({ sectionIndex: 0, paragraphIndex: 0, charOffset: 0 }) }
      listeners.get('cursor-rect-updated')!()
      expect(item.hidden).toBe(true)
      expect(divider.style.display).toBe('none')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
