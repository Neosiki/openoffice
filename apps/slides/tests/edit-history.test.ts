/**
 * Undo and redo in the text being edited, in the steps PowerPoint for Windows takes: what is typed
 * without moving the caret is one, line breaks and all, and every format is one of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditHistory } from '../src/renderer/edit-history'
import { giveFormat, settleMark } from '../src/renderer/caret-format'
import { applySelectionFontFamily, applySelectionRunMarks } from '../src/renderer/TextEditOverlay'

let root: HTMLElement
let history: EditHistory

const text = () => [...root.children].map((p) => p.textContent).join('/')
const caretAt = () => {
  const { anchorNode, anchorOffset } = window.getSelection()!
  const head = document.createRange()
  head.selectNodeContents(root)
  head.setEnd(anchorNode!, anchorOffset)
  return head.toString().length
}
const last = () => root.lastElementChild!
/** what the browser does for a typed letter, and the editor after it */
const type = (typed: string) => {
  for (const ch of typed) {
    const sel = window.getSelection()!
    if (!(sel.anchorNode instanceof Text)) sel.collapse(last().appendChild(new Text('')), 0)
    const node = sel.anchorNode as Text
    const at = sel.anchorOffset
    node.insertData(at, ch)
    // the input event comes before the caret moves past the letter
    const end = node.data.length - at
    settleMark()
    history.take('insertText')
    sel.collapse(node, node.data.length - end + 1)
    history.move()
  }
}
const enter = () => {
  const next = document.createElement('div')
  root.appendChild(next)
  window.getSelection()!.collapse(next.appendChild(new Text('')), 0)
  history.take('insertParagraph')
  history.move()
}
const back = () => {
  const { anchorNode, anchorOffset } = window.getSelection()!
  ;(anchorNode as Text).deleteData(anchorOffset - 1, 1)
  window.getSelection()!.collapse(anchorNode, anchorOffset - 1)
  history.take('deleteContentBackward')
  history.move()
}
const goTo = (offset: number) => {
  window.getSelection()!.collapse(root.querySelector('div')!.firstChild!, offset)
  history.move()
}
/** the observer of the history runs when the script is done */
const settled = () => new Promise<void>((done) => queueMicrotask(() => queueMicrotask(done)))

beforeEach(() => {
  root = document.createElement('div')
  root.setAttribute('contenteditable', 'true')
  Object.defineProperty(root, 'isContentEditable', { value: true })
  root.tabIndex = 0
  root.innerHTML = '<div>base </div>'
  document.body.appendChild(root)
  root.focus()
  window.getSelection()!.collapse(root.firstChild!.firstChild, 5)
  history = new EditHistory(root)
  history.move()
})
afterEach(() => {
  history.close()
  root.remove()
  vi.useRealTimers()
})

describe('a step back in the text being edited', () => {
  it('takes all that was typed, with its line breaks', () => {
    type('abc')
    enter()
    type('def')
    expect(text()).toBe('base abc/def')
    history.step(-1)
    expect([text(), caretAt()]).toEqual(['base ', 5])
    history.step(1)
    expect([text(), caretAt()]).toEqual(['base abc/def', 11])
  })

  it('takes what was deleted by itself', () => {
    type('abc')
    back()
    back()
    type('x')
    history.step(-1)
    expect(text()).toBe('base a')
    history.step(-1)
    expect([text(), caretAt()]).toEqual(['base abc', 8])
  })

  it('takes less when the caret was moved, or after a pause', () => {
    vi.useFakeTimers()
    type('abc')
    goTo(7)
    type('z')
    history.step(-1)
    expect([text(), caretAt()]).toEqual(['base abc', 7])
    vi.advanceTimersByTime(3500)
    type('de')
    vi.advanceTimersByTime(3500)
    type('fg')
    history.step(-1)
    expect(text()).toBe('base abdec')
  })

  it('takes what was pasted with all that was made of it since', async () => {
    history.expect(true)
    root.firstElementChild!.insertAdjacentHTML(
      'beforeend',
      '<span style="font-size: 9pt">in</span>',
    )
    // the observer runs before the input event, where the size is made one of the editor's
    await settled()
    root.querySelector('span')!.style.fontSize = '12px'
    history.take('insertFromPaste')
    history.expect(false)
    await settled()
    expect(text()).toBe('base in')
    history.step(-1)
    expect(text()).toBe('base ')
    history.step(1)
    expect(root.innerHTML).toContain('font-size: 12px')
  })

  it('takes a format alone, whatever set it', async () => {
    type('alpha')
    window.getSelection()!.selectAllChildren(root)
    history.move()
    applySelectionFontFamily('Georgia')
    await settled()
    const paragraph = root.firstElementChild as HTMLElement
    paragraph.dataset.bullet = 'char'
    await settled()
    expect(root.querySelector('[data-latin-font]')).not.toBeNull()

    history.step(-1)
    expect(root.querySelector('[data-bullet]')).toBeNull()
    expect(root.querySelector('[data-latin-font]')).not.toBeNull()
    history.step(-1)
    expect(root.querySelector('[data-latin-font]')).toBeNull()
    expect(text()).toBe('base alpha')
    expect(window.getSelection()!.toString()).toBe('base alpha')
    history.step(1)
    history.step(1)
    expect(root.querySelector('[data-bullet] [data-latin-font]')).not.toBeNull()
  })

  it('is not made of a format that waits for text', async () => {
    type('abc')
    giveFormat(root, () => applySelectionRunMarks({ letterSpacingPt: 3 }))
    await settled()
    type('xy')
    expect(root.querySelector('[data-spc]')!.textContent).toBe('xy')
    history.step(-1)
    expect(text()).toBe('base ')
  })

  it('is not made of a fragment that lets go of its place', async () => {
    root.innerHTML =
      '<div><span data-layout-fragment="true" style="display: inline-block; width: 40px; white-space: pre; font-size: 20px;">base</span></div>'
    await settled()
    const fragment = root.querySelector('span')!
    for (const name of ['display', 'width', 'white-space']) fragment.style.removeProperty(name)
    await settled()
    fragment.style.fontSize = '30px'
    await settled()
    history.step(-1)
    expect(root.querySelector('span')!.style.cssText).toBe('font-size: 20px;')
  })

  it('leaves nothing to redo once something else is typed', () => {
    type('abc')
    history.step(-1)
    type('z')
    history.step(1)
    expect(text()).toBe('base z')
  })

  it('tells when it has no step that way, and when the text is as it was opened', () => {
    expect([history.step(-1), history.step(1), history.untouched]).toEqual([false, false, true])
    type('abc')
    expect([history.step(1), history.untouched]).toEqual([false, false])
    expect([history.step(-1), history.untouched]).toEqual([true, true])
    expect(history.step(-1)).toBe(false)
  })

  it('takes a syllable an input method was still at with the rest', () => {
    history.compose(true)
    const node = window.getSelection()!.anchorNode as Text
    for (const syllable of ['ㅎ', '하', '한']) {
      node.data = `base ${syllable}`
      history.take('insertCompositionText')
    }
    window.getSelection()!.collapse(node, 6)
    history.compose(false)
    type('글')
    history.step(-1)
    expect(text()).toBe('base ')
  })
})
