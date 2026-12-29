/** Typing on what is selected: where it goes, and the editor that stands by there for it. */
import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShapeRenderNode } from '@genoffice/pptx-render'
import type { ActionCtx, EditingState } from '../src/renderer/action-context'
import { focusedElement, pageTextSelected } from '../src/renderer/active-edit'
import { endOf } from '../src/renderer/editor-points'
import {
  handleGlobalKeydown,
  inTextField,
  startTyping,
  typeTarget,
  type TypeTarget,
} from '../src/renderer/keyboard-actions'
import {
  restoreEditSelection,
  saveEditSelection,
  stepEditHistory,
  TextEditOverlay,
} from '../src/renderer/TextEditOverlay'
import { useStandbyEditor } from '../src/renderer/use-standby-editor'

// these draw slides for the clipboard and for export, with a canvas that is not there
vi.mock('../src/renderer/clipboard-actions', () => ({}))
vi.mock('../src/renderer/slide-actions', () => ({}))
vi.mock('../src/renderer/file-actions', () => ({}))

type View = Parameters<typeof useStandbyEditor>[0]

const box = { x: 10, y: 20, w: 200, h: 40, rotationDeg: 0 }
const textOf = (text: string) => ({
  insets: { l: 0, t: 0, r: 0, b: 0 },
  lines: [
    {
      top: 0,
      height: 20,
      paraStart: true,
      runs: [{ text, x: 0, baselineY: 16, widthPx: 60, fontSizePx: 16, fontFamily: 'Calibri' }].map(
        (run) => ({ ...run, color: '#000000', srcRunIdx: 0 }),
      ),
    },
  ],
})
const shape = (sourceId: string, text = '원래 글') =>
  ({
    id: `n-${sourceId}`,
    type: 'shape',
    sourceId,
    box,
    text: textOf(text),
  }) as unknown as ShapeRenderNode
const cell = (row: number, col: number) => ({ row, col, rowSpan: 1, colSpan: 1 })
const table = {
  id: 'n-t',
  type: 'table',
  sourceId: 't',
  box,
  cells: [cell(1, 0), cell(0, 1), cell(0, 0), cell(1, 1)],
}

/** A slide with these on it, `ids` of them selected */
function viewWith(nodes: unknown[], ids: string[], over: Partial<View> = {}): View {
  return {
    slide: { nodes } as unknown as View['slide'],
    selectedIds: ids,
    tableSelection: null,
    findNodeCtx: ((id: string) => {
      const node = (nodes as ShapeRenderNode[]).find((n) => n.sourceId === id)
      return node ? { node } : null
    }) as unknown as View['findNodeCtx'],
    ...over,
  }
}
/** The last column of the table, selected from the bottom up */
const upward = {
  sourceId: 't',
  anchor: { row: 1, col: 1 },
  focus: { row: 0, col: 1 },
  cells: [
    { row: 1, col: 1 },
    { row: 0, col: 1 },
  ],
} as unknown as View['tableSelection']

describe('where typing goes', () => {
  it('is after the text of the one shape selected, in its group too', () => {
    expect(typeTarget(viewWith([shape('a'), shape('b')], ['b']))).toEqual({
      shape: { sourceId: 'b' },
    })
    const inGroup = viewWith([], ['b'], {
      findNodeCtx: (() => ({ node: shape('b'), groupId: 'g' })) as unknown as View['findNodeCtx'],
    })
    expect(typeTarget(inGroup)).toEqual({ shape: { sourceId: 'b', groupId: 'g' } })
  })

  it('is nowhere with several selected, none, or one that takes no text', () => {
    const picture = { ...shape('p'), type: 'picture' }
    expect(typeTarget(viewWith([shape('a'), shape('b')], ['a', 'b']))).toBeNull()
    expect(typeTarget(viewWith([shape('a')], []))).toBeNull()
    expect(typeTarget(viewWith([picture], ['p']))).toBeNull()
  })

  it('is after the text of the first cell of a table', () => {
    expect(typeTarget(viewWith([table], ['t']))).toEqual({
      cell: { sourceId: 't', row: 0, col: 0 },
    })
  })

  it('is over the text of the first cell selected, whichever way they were', () => {
    expect(typeTarget(viewWith([table], ['t'], { tableSelection: upward }))).toEqual({
      cell: { sourceId: 't', row: 0, col: 1, selectAll: true },
    })
  })
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLElement
const render = (element: React.ReactElement) => act(() => root!.render(element))
/** What waits for the browser to put the focus somewhere has run after this */
const settled = () => act(() => new Promise((r) => setTimeout(r, 5)))

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  window.getSelection()?.removeAllRanges()
  vi.restoreAllMocks()
})

describe('the end of the text, for the caret', () => {
  const FIELD = '<span contenteditable="false">3</span>'
  it.each([
    ['after the last letter', '<div>one</div><div><span>two</span></div>', '#text:3'],
    ['on a last line that is blank', '<div>one</div><div><br></div>', 'DIV:0'],
    ['after a field', `<div>page <span>${FIELD}</span></div>`, 'SPAN:1'],
    ['in a box with no paragraph yet', '', 'P:0'],
  ])('is %s', (_what, html, at) => {
    const root = document.createElement('p')
    root.innerHTML = html
    // jsdom has no contentEditable
    for (const el of root.querySelectorAll<HTMLElement>('[contenteditable]'))
      el.contentEditable = 'false'
    const [node, offset] = endOf(root)
    expect(`${node.nodeName}:${offset}`).toBe(at)
  })
})

describe('the focus of the editor that stands by', () => {
  let target: TypeTarget | null
  function Host({ view, off = false }: { view: View; off?: boolean }) {
    target = useStandbyEditor(view, off)
    return target && createElement('div', { 'data-standby': true, tabIndex: 0 })
  }
  const show = (view: View, off = false) => render(createElement(Host, { view, off }))
  const standing = () => document.activeElement === host.querySelector('[data-standby]')
  const press = (type: string, pointerType = 'mouse', on: Node = document.body) =>
    on.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType }))
  const add = (html: string) => {
    document.body.insertAdjacentHTML('beforeend', html)
    return document.body.lastElementChild!.querySelector<HTMLElement>('button, input')!
  }
  const a = viewWith([shape('a'), shape('b')], ['a'])

  it('is another editor for another target and after an edit, and the same when the slide changes', () => {
    const session = () => (target as { shape: EditingState }).shape.session
    show(a)
    const first = session()
    show(viewWith([{ ...shape('a'), box: { ...box, x: 50 } }], ['a']))
    expect(session()).toBe(first)
    show(viewWith([shape('a'), shape('b')], ['b']))
    const second = session()
    expect(second).not.toBe(first)
    show(viewWith([shape('b')], ['b']), true)
    expect(target).toBeNull()
    show(viewWith([shape('b')], ['b']))
    expect(session()).not.toBe(second)
  })

  it('is there when nothing else has it', async () => {
    show(a)
    await settled()
    expect(standing()).toBe(true)

    const field = add('<p><input></p>')
    field.focus()
    await settled()
    expect(document.activeElement).toBe(field)
    field.blur()
    await settled()
    expect(standing()).toBe(true)
  })

  it('waits for the button of the mouse to be let go', async () => {
    show(viewWith([shape('a')], []))
    press('pointerdown')
    show(a)
    await settled()
    expect(standing()).toBe(false)
    press('pointerup')
    await settled()
    expect(standing()).toBe(true)
  })

  it.each(['touch', 'pen'])('is not taken after a %s', async (pointerType) => {
    show(viewWith([shape('a')], []))
    press('pointerdown', pointerType)
    show(a)
    press('pointerup', pointerType)
    await settled()
    expect(standing()).toBe(false)
  })

  it('leaves text that is selected in a panel selected', async () => {
    const answer = document.body.appendChild(document.createElement('p'))
    answer.textContent = 'an answer'
    window.getSelection()!.selectAllChildren(answer)
    show(a)
    await settled()
    expect(standing()).toBe(false)
    expect(pageTextSelected()).toBe(true)
  })

  it('leaves the caret in the text of a panel that was pressed, where Shift selects from', async () => {
    show(a)
    const answer = document.body.appendChild(document.createElement('p'))
    answer.textContent = 'an answer'
    const click = (on: Node, caretIn: Node) => {
      press('pointerdown', 'mouse', on)
      ;(document.activeElement as HTMLElement).blur()
      window.getSelection()!.collapse(caretIn, 0)
      press('pointerup', 'mouse', on)
      return settled()
    }
    await click(answer, answer.firstChild!)
    expect(standing()).toBe(false)
    // elsewhere it is only what is left of that
    await click(document.body.appendChild(document.createElement('i')), answer.firstChild!)
    expect(standing()).toBe(true)
    // and one that selects another object on the slide has done its work there
    await click(answer, answer.firstChild!)
    show(viewWith([shape('a'), shape('b')], ['b']))
    await settled()
    expect(standing()).toBe(true)
  })

  it('comes back from a control of the ribbon that was pressed, not from one reached by Tab', async () => {
    show(a)
    const button = add('<p class="ribbon"><button>B</button></p>')
    press('pointerdown')
    button.focus()
    await settled()
    press('pointerup')
    await settled()
    expect(standing()).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    button.focus()
    await settled()
    expect(document.activeElement).toBe(button)
    // a dialog that it opened gives it the focus back
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    button.blur()
    button.focus()
    await settled()
    expect(standing()).toBe(true)

    const field = add('<p class="ribbon"><input type="text"></p>')
    press('pointerdown')
    field.focus()
    press('pointerup')
    await settled()
    expect(document.activeElement).toBe(field)
  })

  it('leaves the focus to a list of the ribbon while it is open', async () => {
    show(a)
    const list = add(
      '<p class="ribbon"><button class="gs-dd-btn" aria-expanded="true">1</button></p>',
    )
    press('pointerdown')
    list.focus()
    press('pointerup')
    await settled()
    expect(document.activeElement).toBe(list)
    list.setAttribute('aria-expanded', 'false')
    press('pointerdown')
    press('pointerup')
    await settled()
    expect(standing()).toBe(true)
  })
})

describe('the editor that stands by', () => {
  const setEditing = vi.fn()
  const onCommit = vi.fn()
  const onCancel = vi.fn()
  function Host({ text, all }: { text?: string; all?: boolean }) {
    const [editing, edit] = useState<object | null>(null)
    setEditing.mockImplementation(edit)
    const target = { shape: { sourceId: 'a', session: 7 } }
    return createElement(TextEditOverlay, {
      node: shape('a', text),
      scale: 1,
      standby: !editing,
      selectAll: all,
      onStart: () => startTyping({ setEditing } as unknown as ActionCtx, target),
      onCommit,
      onCancel,
    })
  }
  const editor = () => host.querySelector<HTMLElement>('[contenteditable]')!
  const caret = () => {
    const sel = window.getSelection()!
    const before = document.createRange()
    before.selectNodeContents(editor())
    before.setEnd(sel.focusNode!, sel.focusOffset)
    return `${before}|`
  }
  const input = (inputType: string, data: string | null = null) => {
    const e = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true })
    act(() => void editor().dispatchEvent(e))
    return e
  }
  const focus = () =>
    act(() => {
      editor().focus()
      // a browser has put its caret in by the time it tells of the focus, jsdom does after
      editor().dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    })
  beforeEach(() => {
    vi.clearAllMocks()
    render(createElement(Host, {}))
  })

  it('has the text, with the caret after it, for as long as the focus', () => {
    expect(editor().textContent).toBe('')
    focus()
    expect(caret()).toBe('원래 글|')
    // the text changed meanwhile, by the AI or an undo
    render(createElement(Host, { text: '새 글' }))
    expect(caret()).toBe('새 글|')
    act(() => editor().blur())
    expect(editor().textContent).toBe('')
    expect(onCommit).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('leaves the keys to the slide until typing begins', () => {
    focus()
    // jsdom has no isContentEditable
    Object.defineProperty(editor(), 'isContentEditable', { value: true })
    expect(editor().className).toBe('')
    expect(focusedElement()).toBe(document.body)
    expect(inTextField()).toBeFalsy()
    expect(stepEditHistory(-1)).toBeNull()
    saveEditSelection()
    expect(restoreEditSelection()).toBe(false)

    const key = (key: string) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      act(() => void editor().dispatchEvent(e))
      return e.defaultPrevented
    }
    expect(['Escape', 'Enter', 'Tab', 'ArrowLeft', 'r'].map(key)).toEqual(Array(5).fill(false))
    // the caret stays where the typing goes
    expect(['Home', 'End', 'PageDown'].map(key)).toEqual(Array(3).fill(true))
    expect(setEditing).not.toHaveBeenCalled()
  })

  it.each(['insertFromPaste', 'deleteContentBackward', 'insertParagraph', 'formatBold'])(
    'does no %s, which is for the slide',
    (inputType) => {
      focus()
      expect(input(inputType).defaultPrevented).toBe(true)
      expect(setEditing).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['a letter', () => input('insertText', 'r')],
    ['a composed one', () => editor().dispatchEvent(new Event('compositionstart'))],
  ])('goes on as the editor of the text from %s', (_what, type) => {
    const before = editor()
    focus()
    act(() => {
      const e = type()
      // it goes in right after, so all has to be ready for it by now
      expect(typeof e === 'object' && e.defaultPrevented).toBe(false)
      expect(before.className).toBe('slide-text-editor')
      expect(caret()).toBe('원래 글|')
    })
    expect(setEditing).toHaveBeenCalledWith({ sourceId: 'a', session: 7 })
    expect(editor()).toBe(before)
    expect(focusedElement()).toBe(before)
  })

  it('has the text of a cell among those selected selected, and it is not what is copied', () => {
    render(createElement(Host, { all: true }))
    focus()
    expect(window.getSelection()!.toString()).toBe('원래 글')
    expect(pageTextSelected()).toBe(false)
  })
})

describe('the keys of the slide with an editor standing by', () => {
  const press = (key: string, over: object = {}) => {
    host.replaceChildren()
    const el = host.appendChild(document.createElement('div'))
    el.dataset.standby = 'true'
    el.tabIndex = 0
    const ctx = {
      ...viewWith([shape('a'), shape('b'), table], ['a']),
      setEditing: vi.fn(),
      setEditingCell: vi.fn(),
      setTableSelection: vi.fn(),
      setSelectedIds: vi.fn(),
      slides: [{}, {}],
      current: 0,
      inkTool: 'select',
      viewMode: 'normal',
      ...over,
    }
    const e = new KeyboardEvent('keydown', { key, cancelable: true })
    handleGlobalKeydown(ctx as unknown as ActionCtx, e, 'Win32')
    return { ctx, prevented: e.defaultPrevented, standing: document.activeElement === el }
  }
  const cells = { selectedIds: ['t'], tableSelection: upward }

  it('gives a letter to it, which had not the focus after a touch', () => {
    const { ctx, prevented, standing } = press('r')
    expect([prevented, standing]).toEqual([false, true])
    expect(ctx.setEditing).not.toHaveBeenCalled()
    expect(press('r', cells).standing).toBe(true)
  })

  it.each(['Enter', 'F2'])('selects all of the text on %s', (key) => {
    expect(press(key).ctx.setEditing).toHaveBeenCalledWith({ sourceId: 'a', selectAll: true })
    const { ctx } = press(key, { selectedIds: ['t'] })
    expect(ctx.setEditingCell).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 't', row: 0, col: 0, selectAll: true }),
    )
  })

  it('empties the first of the cells selected on Enter', () => {
    const { ctx } = press('Enter', cells)
    expect(ctx.setTableSelection).toHaveBeenCalledWith(null)
    expect(ctx.setEditingCell).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 't', row: 0, col: 1, clear: true }),
    )
  })

  it('goes to the next shape on Tab', () => {
    expect(press('Tab').ctx.setSelectedIds).toHaveBeenCalledWith(['b'])
  })

  it('leaves Escape to the field that gave up the focus on it', () => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    e.preventDefault()
    const setSelectedIds = vi.fn()
    const ctx = { ...viewWith([shape('a')], ['a']), setSelectedIds, inkTool: 'select' }
    handleGlobalKeydown(ctx as unknown as ActionCtx, e, 'Win32')
    expect(setSelectedIds).not.toHaveBeenCalled()
  })
})
