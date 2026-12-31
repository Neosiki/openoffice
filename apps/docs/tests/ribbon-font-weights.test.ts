// A weight is picked in the font list below its family and written as the font Word
// knows it by (#1156: Word offers every weight of Noto Sans SC, the editor offered one).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/renderer/editor/extensions'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { Ribbon } from '../src/renderer/components/Ribbon'
import { ribbonProps } from './helpers/ribbon-props'

vi.hoisted(() => {
  // before the module that asks for the PC's fonts loads
  const weight = (name: string, label: string, value: number) => ({
    name,
    label,
    weight: value,
    local: [name],
  })
  Object.assign(globalThis, {
    queryLocalFonts: async () => [{ family: 'Noto Sans SC' }, { family: 'Paperlogy' }],
    desktop: {
      fontFamilyInfo: async () => [
        [
          'Noto Sans SC',
          {
            hangul: false,
            ea: true,
            weights: [
              weight('Noto Sans SC Light', 'Light', 300),
              weight('Noto Sans SC', 'Regular', 400),
              weight('Noto Sans SC Black', 'Black', 900),
            ],
          },
        ],
        [
          'Paperlogy',
          {
            hangul: true,
            officeNames: ['Paperlogy 3 Light', 'Paperlogy 4 Regular'],
            weights: [
              weight('Paperlogy 3 Light', '3 Light', 300),
              weight('Paperlogy 4 Regular', '4 Regular', 400),
            ],
          },
        ],
        ['Paperlogy 4 Regular', { hangul: true }],
      ],
    },
  })
})

const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

describe('font weights in the ribbon', () => {
  let editor: Editor
  let host: HTMLDivElement
  let root: Root
  const render = () =>
    act(() => root.render(createElement(Ribbon, ribbonProps(editor, computeFormatState(editor)))))
  const box = () => host.querySelector<HTMLInputElement>('input.rb-font-family')!
  const menu = () => host.querySelector('.rb-font-family-menu')
  const row = (text: string) =>
    [...menu()!.querySelectorAll<HTMLButtonElement>('[data-font-key]')].find(
      (el) => el.textContent === text,
    )
  const openList = () =>
    act(() => host.querySelector<HTMLButtonElement>('.rb-combo-caret')!.click())
  const weightsOf = (family: string) =>
    row(family)!.parentElement!.querySelector<HTMLButtonElement>('.gs-font-weights')
  const key = (k: string) =>
    act(() => {
      box().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    })
  const type = (text: string) =>
    act(() => {
      box().focus()
      setNative.call(box(), text)
      box().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    })
  const attrs = () => editor.getAttributes('docTextStyle')

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
    editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'abc 가나' }] }],
      },
    })
    editor.commands.selectAll()
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    render()
    openList()
    await act(async () => {
      await vi.waitFor(() => expect(weightsOf('Noto Sans SC')).not.toBeNull())
    })
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    editor.destroy()
    vi.unstubAllGlobals()
  })

  it('are listed below the family by its button and written as a font of their own', () => {
    expect(row('Light')).toBeUndefined()
    act(() => weightsOf('Noto Sans SC')!.click())
    // the list stays, with the weights drawn in themselves
    expect(row('Light')!.style.fontFamily).toContain('Noto Sans SC Light')
    expect(row('Light')!.getAttribute('aria-label')).toBe('Noto Sans SC Light')
    act(() => row('Light')!.click())
    expect(menu()).toBeNull()
    expect(attrs()).toMatchObject({
      fontAscii: 'Noto Sans SC Light',
      eastAsiaFont: 'Noto Sans SC Light',
    })
  })

  it('are open and checked where the text is set in one', () => {
    editor.commands.setMark('docTextStyle', {
      fontAscii: 'Noto Sans SC Black',
      font: 'Noto Sans SC Black',
    })
    render()
    expect(box().value).toBe('Noto Sans SC Black')
    expect(row('Black')!.className).toContain('active')
    expect(row('Noto Sans SC')!.className).not.toContain('active')
  })

  it('are found by typing', () => {
    type('noto sans sc l')
    expect(box().value).toBe('Noto Sans SC Light')
    expect(menu()!.querySelector('.kbd-focus')!.textContent).toBe('Light')
    key('Enter')
    expect(attrs().fontAscii).toBe('Noto Sans SC Light')
  })

  it('can be typed on after the name of the family', () => {
    type('noto sans')
    type('noto sans s') // completes to the same name, so nothing is drawn anew
    expect(box().value).toBe('Noto Sans SC')
    type('Noto Sans SC ')
    expect([box().selectionStart, box().selectionEnd]).toEqual([13, 13])
  })

  it('open and close with the arrow keys', () => {
    type('noto sans sc')
    expect(row('Light')).toBeUndefined()
    key('ArrowRight')
    expect(row('Light')).toBeDefined()
    key('ArrowDown')
    expect(box().value).toBe('Noto Sans SC Light')
    key('ArrowUp')
    key('ArrowLeft')
    expect(row('Light')).toBeUndefined()
  })

  it('a family Word does not know by its name is written as its plain weight', () => {
    act(() => row('Paperlogy')!.click())
    expect(attrs()).toMatchObject({
      fontAscii: 'Paperlogy 4 Regular',
      eastAsiaFont: 'Paperlogy 4 Regular',
    })
    type('paperlogy')
    key('Escape')
    type('paperlogy')
    key('Enter')
    expect(attrs().fontAscii).toBe('Paperlogy 4 Regular')
  })
})
