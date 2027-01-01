// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import { isTypedElsewhere, selectWithoutFocus } from '../src/renderer/focus-hold'

class CellEditor {
  focus(): void {
    at('cell').focus()
  }
}

const at = (id: string): HTMLElement => document.getElementById(id)!

beforeEach(() => {
  document.body.innerHTML = `
    <div id="univer-container"><div id="cell" tabindex="0"></div><input id="name-box" /></div>
    <button id="ribbon"></button>
    <textarea id="ai"></textarea>
    <div role="dialog"><input id="password" type="password" /></div>`
})

describe('the first selected cell', () => {
  it('leaves the focus with a field, in a dialog too', () => {
    for (const id of ['ai', 'password']) {
      at(id).focus()
      const editor = new CellEditor()
      let selected = false
      selectWithoutFocus(editor, () => {
        editor.focus()
        selected = true
      })
      expect(selected).toBe(true)
      expect(document.activeElement, id).toBe(at(id))
      // later calls are for the person who goes back to the grid
      editor.focus()
      expect(document.activeElement, id).toBe(at('cell'))
    }
  })

  it('takes it from the page, a ribbon button and the grid', () => {
    for (const id of [null, 'ribbon', 'name-box']) {
      ;(document.activeElement as HTMLElement).blur()
      if (id) at(id).focus()
      expect(isTypedElsewhere()).toBe(false)
      const editor = new CellEditor()
      selectWithoutFocus(editor, () => editor.focus())
      expect(document.activeElement, String(id)).toBe(at('cell'))
    }
  })

  it('gives the editor its focus back when the selection fails, and works without one', () => {
    at('ai').focus()
    const editor = new CellEditor()
    expect(() =>
      selectWithoutFocus(editor, () => {
        throw new Error('no cell')
      }),
    ).toThrow('no cell')
    editor.focus()
    expect(document.activeElement).toBe(at('cell'))

    at('ai').focus()
    let selected = false
    selectWithoutFocus(null, () => (selected = true))
    expect(selected).toBe(true)
  })
})
