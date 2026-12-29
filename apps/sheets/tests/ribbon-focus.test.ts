// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  giveBackFocusAfterClick,
  giveBackFocusAfterKey,
  keepsFocus,
} from '../src/renderer/ribbon-focus'

const focusSheet = vi.fn(() => document.querySelector<HTMLElement>('#grid')!.focus())
const frames: FrameRequestCallback[] = []
const draw = (): void => frames.splice(0).forEach((frame) => frame(0))

beforeEach(() => {
  focusSheet.mockClear()
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  document.body.innerHTML = `
    <div id="grid" tabindex="0"></div>
    <textarea id="ai"></textarea>
    <header>
      <button id="center"><i>c</i></button>
      <button id="menu" aria-haspopup="listbox" aria-expanded="false"></button>
      <button id="open-menu" aria-haspopup="listbox" aria-expanded="true"></button>
      <button id="option"></button>
      <label id="more">More<input type="color" id="color" /></label>
      <label id="autosave">Auto<input type="checkbox" id="check" /></label>
      <input id="size" />
    </header>`
})
afterEach(() => {
  frames.length = 0
  vi.unstubAllGlobals()
})

const at = (id: string): HTMLElement => document.getElementById(id)!
const header = (): Element => document.querySelector('header')!
function press(id: string, detail = 1): void {
  at(id).focus()
  giveBackFocusAfterClick({ target: at(id), currentTarget: header(), detail }, focusSheet)
}

describe('the keyboard after a press in the ribbon', () => {
  it('goes back to the sheet from a button, and from the button of an open menu', () => {
    press('center')
    expect(document.activeElement).toBe(at('grid'))
    press('open-menu')
    expect(document.activeElement).toBe(at('grid'))
  })

  it('stays with a menu that opens and with a field', () => {
    for (const id of ['menu', 'size']) {
      press(id)
      expect(document.activeElement, id).toBe(at(id))
    }
    expect(keepsFocus(at('more'))).toBe(true)
    expect(keepsFocus(at('autosave'))).toBe(false)
    expect(keepsFocus(at('center').firstElementChild!)).toBe(false)
  })

  it('stays on a button pressed with the keyboard, unless the button is gone', () => {
    press('center', 0)
    draw()
    expect(document.activeElement).toBe(at('center'))
    press('option', 0)
    at('option').remove()
    draw()
    expect(document.activeElement).toBe(at('grid'))
  })

  it('leaves the focus where the command put it', () => {
    at('ai').focus()
    giveBackFocusAfterClick(
      { target: at('center'), currentTarget: header(), detail: 1 },
      focusSheet,
    )
    draw()
    expect(document.activeElement).toBe(at('ai'))
  })

  it('does not reach behind a dialog', () => {
    press('option', 0)
    at('option').remove()
    document.body.insertAdjacentHTML('beforeend', '<div class="dialog-backdrop"></div>')
    draw()
    expect(focusSheet).not.toHaveBeenCalled()
  })

  it('goes back with Escape, and with Enter from a field that is done', () => {
    const key = (name: string, isComposing = false): void =>
      giveBackFocusAfterKey({ key: name, nativeEvent: { isComposing } }, focusSheet)
    at('menu').focus()
    key('Escape')
    expect(document.activeElement).toBe(at('grid'))

    at('center').focus()
    key('Enter')
    expect(document.activeElement).toBe(at('center'))

    at('size').focus()
    key('Escape', true)
    expect(document.activeElement).toBe(at('size'))
    at('size').blur()
    key('Enter')
    expect(document.activeElement).toBe(at('grid'))
  })
})
