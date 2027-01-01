// The two tabs of a table and their dialogs: what they show of the table and what they ask for.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('../src/renderer/TextEditOverlay', () => ({
  restoreEditSelection: vi.fn(() => false),
  saveEditSelection: vi.fn(),
}))

import {
  RibbonTableDesignTab,
  RibbonTableLayoutTab,
} from '../src/renderer/components/RibbonTableTabs'
import { CellMarginsDialog, SplitCellsDialog } from '../src/renderer/components/TableDialogs'
import type { RibbonTabCtx } from '../src/renderer/components/ribbon-shared'
import { LocaleProvider, setModuleLang, t } from '../src/renderer/i18n/locale'
import { NO_TABLE_STYLE } from '../src/renderer/table-styles'
import { targetIn } from '../src/renderer/table-target'
import { restoreEditSelection } from '../src/renderer/TextEditOverlay'
import type { TableRibbon } from '../src/renderer/use-table-tools'
import { makeTable } from './helpers/table'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
setModuleLang('ko')

const CM = 360000
const IDS = Array.from({ length: 74 }, (_, i) => `{S${i}}`)
const samples = IDS.map((id, i) => ({
  id,
  name: i === 43 ? 'Medium Style 2 - Accent 1' : `Style ${i}`,
  cells: Array.from({ length: 25 }, () => ({ fill: '#4472C4', ink: '#FFFFFF', bold: false })),
  across: [],
  down: [],
}))
const tableStyleSamples = vi.fn(async () => samples)
;(window as unknown as { slidesApi: unknown }).slidesApi = {
  tableStyleSamples,
  onLanguageChanged: () => () => {},
}

const roots: Array<{ root: Root; container: HTMLElement }> = []
afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  vi.clearAllMocks()
})
async function mount(el: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  await act(async () => root.render(createElement(LocaleProvider, { initial: 'ko', children: el })))
  return container
}

const table = makeTable(3, 3, {
  styleId: IDS[43],
  styleFlags: { firstRow: true, bandRow: true },
} as never)

function tools(over: Partial<TableRibbon> = {}): TableRibbon {
  const command = () => vi.fn()
  return {
    target: targetIn(table, [{ row: 1, col: 1 }]),
    slideIndex: 2,
    sizes: { row: CM, col: null, w: 9 * CM, h: 3 * CM },
    margins: 'normal',
    tool: null,
    pickTool: command(),
    canMerge: false,
    gridlines: true,
    lockRatio: false,
    pen: { color: null, widthPt: 1, dash: 'solid' },
    shade: '#D6E4F0',
    shadeTheme: undefined,
    borders: 'all',
    toggleGridlines: command(),
    setLockRatio: command(),
    setPen: command(),
    setStyle: command(),
    shadeCells: command(),
    pattern: null,
    patternCells: command(),
    addEffect: command(),
    drawBorders: command(),
    select: command(),
    insert: command(),
    remove: command(),
    merge: command(),
    openSplit: command(),
    setSize: command(),
    distribute: command(),
    setTableSize: command(),
    setMargins: command(),
    openMargins: command(),
    ...over,
  }
}
/** What the ribbon hands to its tabs, as far as these two use it */
function rb(over: object = {}): RibbonTabCtx & { table: TableRibbon } {
  return {
    t,
    table: tools(),
    text: { body: { anchor: 'middle', vert: 'horz' }, setAnchor: vi.fn(), setDirection: vi.fn() },
    curAlign: 'center',
    onAlign: vi.fn(),
    insertDrop: null,
    setInsertDrop: vi.fn(),
    setCollapseOpen: vi.fn(),
    closePanels: vi.fn(),
    collapsedGroups: [],
    collapseOpen: null,
    ...over,
  } as unknown as RibbonTabCtx & { table: TableRibbon }
}
const button = (at: HTMLElement, label: string) => {
  const hit = [...at.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.dataset.tip ?? b.textContent?.trim()) === label,
  )
  if (!hit) throw new Error(`no button "${label}"`)
  return hit
}
const click = (el: Element) =>
  act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })))
const press = (el: Element) =>
  act(() => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })))
const type = (el: HTMLInputElement, value: string, key?: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    if (key) el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })

describe('Table Design', () => {
  const show = async (over: object = {}) => {
    const ctx = rb(over)
    const container = await mount(createElement(RibbonTableDesignTab, { rb: ctx }))
    return { ctx, container }
  }

  it('has the options of the style as they are and turns each around', async () => {
    const { ctx, container } = await show()
    const on = [...container.querySelectorAll('.rb-check.on')].map((c) => c.textContent)
    expect(on).toEqual([t('ribbonHeaderRow'), t('ribbonBandedRows')])
    click(button(container, t('ribbonHeaderRow')))
    expect(ctx.table.setStyle).toHaveBeenLastCalledWith({ firstRow: false })
    click(button(container, t('ribbonLastColumn')))
    expect(ctx.table.setStyle).toHaveBeenLastCalledWith({ lastCol: true })
  })

  it('shows the styles in the theme of the slide with those options, its own among them', async () => {
    const { ctx, container } = await show()
    expect(tableStyleSamples).toHaveBeenCalledWith({
      slideIndex: 2,
      flags: { firstRow: true, bandRow: true },
    })
    const cards = [...container.querySelectorAll('.rb-strip .rb-table-style')]
    expect(cards).toHaveLength(7)
    const own = cards.find((c) => c.getAttribute('aria-pressed') === 'true')!
    expect(own.getAttribute('aria-label')).toBe('보통 스타일 2 - 강조 1')
    click(cards[0]!)
    expect(ctx.table.setStyle).toHaveBeenCalledWith({ styleId: IDS[42] })
  })

  it('lists all of them by section, and takes the style away', async () => {
    const { ctx, container } = await show({ insertDrop: 'tableStyles' })
    const grids = [...container.querySelectorAll('.rb-table-styles-grid')]
    expect(grids.map((g) => g.children.length)).toEqual([14, 21, 28, 11])
    click(button(container, t('ribbonTsClear')))
    expect(ctx.table.setStyle).toHaveBeenCalledWith({ styleId: NO_TABLE_STYLE })
    expect(ctx.setInsertDrop).toHaveBeenCalledWith(null)
  })

  it('fills the cells with a pattern, and gives the one there is another color', async () => {
    const { ctx, container } = await show({ insertDrop: 'tablePattern' })
    const tiles = container.querySelectorAll('.fp-pattern')
    expect(tiles).toHaveLength(48)
    click(tiles[0]!)
    expect(ctx.table.patternCells).toHaveBeenLastCalledWith({ pattern: 'pct5' })
    // no pattern yet, so no colors of one
    expect(container.querySelector('.rb-patterns .fp-color-well')).toBeNull()

    const pattern = { kind: 'pattern', preset: 'wave', fg: '#112233', bg: '#FFFFFF', cellPx: 8 }
    const had = await show({
      insertDrop: 'tablePattern',
      table: tools({ pattern: pattern as never }),
    })
    expect(had.container.querySelectorAll('.rb-patterns .fp-color-well')).toHaveLength(2)
    const own = had.container.querySelector('.fp-pattern[aria-pressed="true"]')!
    expect(own.getAttribute('aria-label')).toBe(t('panePatWave'))
  })

  it('bevels the cells, and gives the table a shadow or a reflection', async () => {
    const { ctx, container } = await show({ insertDrop: 'tableEffects' })
    const open = async (label: string) => {
      click(button(container, label))
      return [...container.querySelectorAll<HTMLElement>('.rb-fx-items button')]
    }
    const bevels = await open(t('ribbonCellBevel'))
    expect(bevels).toHaveLength(13)
    click(bevels[1]!)
    expect(ctx.table.addEffect).toHaveBeenLastCalledWith({ cellBevel: 'circle' })
    expect(ctx.setInsertDrop).toHaveBeenCalledWith(null)
    const shadows = (await open(t('paneEffShadow'))).filter((b) => !bevels.includes(b))
    // no shadow and 23 of them; there is no pane of options for a table
    expect(shadows).toHaveLength(24)
    click(shadows[0]!)
    expect(ctx.table.addEffect).toHaveBeenLastCalledWith({ shadow: null })
  })

  it('shades and draws borders by the last choice, or by one of the list', async () => {
    const { ctx, container } = await show({ insertDrop: 'tableBorders' })
    click(button(container, t('ribbonGroupShading')))
    expect(ctx.table.shadeCells).toHaveBeenCalledWith('#D6E4F0', undefined)
    click(button(container, t('ribbonBorderAll')))
    expect(ctx.table.drawBorders).toHaveBeenLastCalledWith('all')
    const list = [...container.querySelectorAll('.rb-drop.rb-menu button')]
    expect(list).toHaveLength(12)
    click(list[2]!)
    expect(ctx.table.drawBorders).toHaveBeenLastCalledWith('outside')
  })

  it('is greyed without a table, but for the pen and the eraser', async () => {
    const { container, ctx } = await show({
      table: tools({ target: null, sizes: null, tool: 'pen' }),
    })
    const live = [...container.querySelectorAll('button')].filter((b) => !b.disabled)
    expect(live.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['표 그리기', 'true'],
      ['지우개', 'false'],
    ])
    await act(async () => live[1]!.click())
    expect(ctx.table.pickTool).toHaveBeenCalledWith('eraser')
  })
})

describe('Table Layout', () => {
  const show = async (over: object = {}) => {
    const ctx = rb(over)
    const container = await mount(createElement(RibbonTableLayoutTab, { rb: ctx }))
    const field = (label: string) =>
      container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    return { ctx, field, container }
  }

  it('adds rows and columns and takes them out', async () => {
    const { ctx, container } = await show({ insertDrop: 'tableDelete' })
    click(button(container, t('appCtxInsertRowBelow')))
    click(button(container, t('appCtxInsertColLeft')))
    expect(vi.mocked(ctx.table.insert).mock.calls.flat()).toEqual(['below', 'left'])
    for (const label of [
      'ribbonTblDeleteCols',
      'ribbonTblDeleteRows',
      'ribbonTblDeleteTable',
    ] as const)
      press(button(container, t(label)))
    expect(vi.mocked(ctx.table.remove).mock.calls.flat()).toEqual(['cols', 'rows', 'table'])
  })

  it('merges only where there are cells to merge', async () => {
    const one = await show()
    expect(button(one.container, t('ribbonTblMergeCells')).disabled).toBe(true)
    click(button(one.container, `${t('ribbonTblSplitCells')}…`))
    expect(one.ctx.table.openSplit).toHaveBeenCalled()
    const some = await show({ table: tools({ canMerge: true }) })
    click(button(some.container, t('ribbonTblMergeCells')))
    expect(some.ctx.table.merge).toHaveBeenCalled()
  })

  it('shows the sizes in cm, blank where they differ, and takes one on Enter', async () => {
    const { ctx, field } = await show()
    const row = field(t('ribbonTblRowHeight'))
    expect(row.value).toBe('1 cm')
    expect(field(t('ribbonTblColWidth')).value).toBe('')
    expect(field(t('paneSizeWidth')).value).toBe('9 cm')
    act(() => row.focus())
    type(row, '2', 'Enter')
    expect(vi.mocked(ctx.table.setSize).mock.calls).toEqual([['rows', 2 * CM, true]])
    expect(document.activeElement).toBe(document.body)
    const height = field(t('paneSizeHeight'))
    act(() => height.focus())
    type(height, '6cm')
    act(() => height.blur())
    expect(ctx.table.setTableSize).toHaveBeenLastCalledWith('h', 6 * CM)
  })

  it('leaves a size alone that was not typed anew, or that is no length', async () => {
    const { ctx, field } = await show()
    const row = field(t('ribbonTblRowHeight'))
    for (const [text, key] of [
      ['1 cm', 'Enter'],
      ['abc', 'Enter'],
      ['5cm', 'Escape'],
    ] as const) {
      act(() => row.focus())
      type(row, text, key)
      expect(row.value).toBe('1 cm')
    }
    expect(ctx.table.setSize).not.toHaveBeenCalled()
    expect(restoreEditSelection).toHaveBeenCalledTimes(3)
  })

  it('aligns the text across and down, and marks how it is', async () => {
    const { ctx, container } = await show()
    expect(button(container, t('ribbonAlignCenter')).getAttribute('aria-pressed')).toBe('true')
    expect(button(container, t('ribbonAlignMiddle')).getAttribute('aria-pressed')).toBe('true')
    press(button(container, t('ribbonAlignRight')))
    expect(ctx.onAlign).toHaveBeenCalledWith('right')
    press(button(container, t('ribbonAlignTop')))
    expect(ctx.text.setAnchor).toHaveBeenCalledWith('top')
  })

  it('sets the margins of a preset or opens the dialog', async () => {
    const { ctx, container } = await show({ insertDrop: 'tableMargins' })
    press(button(container, t('ribbonBulletHangNarrow')))
    expect(ctx.table.setMargins).toHaveBeenCalledWith({ l: 45720, r: 45720, t: 45720, b: 45720 })
    click(button(container, t('ribbonCustomMargins')))
    expect(ctx.table.openMargins).toHaveBeenCalled()
  })
})

describe('dialogs', () => {
  const ok = (at: HTMLElement) => button(at, t('ribbonOk'))
  const inputs = (at: HTMLElement) => [...at.querySelectorAll<HTMLInputElement>('input')]

  it('splits into the columns and rows entered, never into one', async () => {
    const onApply = vi.fn()
    await mount(createElement(SplitCellsDialog, { onApply, onClose: vi.fn() }))
    const [cols, rows] = inputs(document.body)
    expect([cols!.value, rows!.value]).toEqual(['2', '1'])
    type(cols!, '1')
    expect(ok(document.body).disabled).toBe(true)
    type(cols!, '80')
    expect(ok(document.body).disabled).toBe(true)
    type(cols!, '3')
    type(rows!, '2')
    click(ok(document.body))
    expect(onApply).toHaveBeenCalledWith(3, 2)
  })

  it('sets only the margins that were typed anew', async () => {
    const onApply = vi.fn()
    await mount(
      createElement(CellMarginsDialog, {
        initial: { l: 91440, r: null, t: 45720, b: 45720 },
        onApply,
        onClose: vi.fn(),
      }),
    )
    const [left, right] = inputs(document.body)
    expect([left!.value, right!.value]).toEqual(['0.25 cm', ''])
    type(right!, '1')
    click(ok(document.body))
    expect(onApply).toHaveBeenCalledWith({ r: CM })
  })
})
