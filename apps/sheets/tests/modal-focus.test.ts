// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isModalOpen } from '../src/renderer/global-shortcuts'
import { holdFocusForModal } from '../src/renderer/modal-focus'

const frames: FrameRequestCallback[] = []
const draw = (): void => frames.splice(0).forEach((frame) => frame(0))
const at = (id: string): HTMLElement => document.getElementById(id)!

class Editor {
  constructor(readonly id: string) {}
  focus(): void {
    at(this.id).focus()
  }
}
const plain = Editor.prototype.focus

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  document.body.innerHTML = `
    <div id="cell" tabindex="0"></div><div id="formula" tabindex="0"></div><textarea id="ai"></textarea>
    <div id="mask"><input id="password" /></div>`
  Editor.prototype.focus = plain
  holdFocusForModal(Editor.prototype)
})
afterEach(() => {
  frames.length = 0
  vi.unstubAllGlobals()
})

describe('the cell editor and an open dialog', () => {
  it.each(['dialog-backdrop', 'gs-imgdlg-mask', 'gs-pl-mask', 'gs-imgview-mask'])(
    'waits behind %s',
    (mask) => {
      at('mask').className = mask
      expect(isModalOpen()).toBe(true)
      at('password').focus()
      new Editor('cell').focus()
      draw()
      expect(document.activeElement).toBe(at('password'))
      // nor when a click on the card left the focus nowhere
      at('password').blur()
      new Editor('cell').focus()
      draw()
      expect(document.activeElement).toBe(document.body)
    },
  )

  it('takes the focus at once with no dialog open', () => {
    expect(isModalOpen()).toBe(false)
    new Editor('cell').focus()
    expect(document.activeElement).toBe(at('cell'))
    expect(frames).toHaveLength(0)
  })

  it('takes it when the dialog is gone and nothing else has it, the last that asked', () => {
    at('mask').className = 'dialog-backdrop'
    at('password').focus()
    new Editor('cell').focus()
    new Editor('formula').focus()
    expect(frames).toHaveLength(1)
    draw()
    at('mask').remove()
    draw()
    expect(document.activeElement).toBe(at('formula'))
    expect(frames).toHaveLength(0)
  })

  it('leaves it where the dialog put it', () => {
    at('mask').className = 'dialog-backdrop'
    new Editor('cell').focus()
    at('mask').remove()
    at('ai').focus()
    draw()
    expect(document.activeElement).toBe(at('ai'))
  })
})
