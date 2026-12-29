/**
 * Typing on what is selected. It needs an editor that is there, with the focus, before the first key:
 * an input method (Korean, Japanese, Chinese…) works only in a field for text and gives up what it
 * composes when the focus moves on, so that of a word whose first letter opened the editor that letter
 * was lost, or came in as the Latin one on its key. This editor stands by unseen, with the text and
 * the caret where the typing goes, and has the focus whenever nothing else does; to the rest of the
 * app that is no focus at all (focusedElement). The first letter turns it into the one that is seen.
 */
import { useEffect, useMemo, useRef } from 'react'
import { pageTextSelected, standbyEditor } from './active-edit'
import { typeTarget, type TypeTarget } from './keyboard-actions'
import { nextCellSession } from './table-actions'

/**
 * In PowerPoint these leave the keys to the slide once they are pressed; here they take the focus.
 * A list that is open has the keys, and closes when its button loses the focus.
 */
const PRESSED =
  ':is(.ribbon, .status-bar) :is(button:not(.gs-dd-btn[aria-expanded="true"]), [type="checkbox"], [type="range"])'

/** What was done last: whether it goes on, with what, and on what since the selection is this one */
interface Press {
  down: boolean
  touch: boolean
  /** none but the Tab key */
  tab: boolean
  on: Node | null
}

function withSession(target: TypeTarget): TypeTarget {
  const session = nextCellSession()
  return 'cell' in target
    ? { cell: { ...target.cell, session } }
    : { shape: { ...target.shape, session } }
}

/** Where typing would go, for the editor that stands by there; `off`: nowhere */
export function useStandbyEditor(
  view: Parameters<typeof typeTarget>[0],
  off: boolean,
): TypeTarget | null {
  const found = off ? null : typeTarget(view)
  // the session makes it a new editor each time, never one that has been typed in
  const target = useMemo(() => found && withSession(found), [JSON.stringify(found)])

  const last = useRef<Press>({ down: false, touch: false, tab: false, on: null })
  useEffect(() => {
    last.current.on = null
    let timer: ReturnType<typeof setTimeout> | undefined
    // later, when the browser has put the focus where the event sends it
    const settle = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const { down, touch, tab, on } = last.current
        if (down) return
        const el = document.activeElement
        if (!tab && el instanceof HTMLElement && el.matches(PRESSED)) el.blur()
        // a finger or a pen in a field for text brings up the keyboard of the screen
        if (touch || document.activeElement !== document.body) return
        // text selected in a panel would not be any more, nor could Shift select from where one was pressed
        const editor = standbyEditor()
        const caret = window.getSelection()?.anchorNode ?? null
        if (pageTextSelected() || (on?.contains(caret) && !editor?.contains(caret))) return
        editor?.focus({ preventScroll: true })
      })
    }
    const onPointer = (e: PointerEvent) => {
      last.current = {
        down: e.type === 'pointerdown',
        touch: e.pointerType !== 'mouse',
        tab: false,
        on: e.type === 'pointerdown' ? (e.target as Node) : last.current.on,
      }
      settle()
    }
    const onKey = (e: KeyboardEvent) => {
      last.current.tab = e.key === 'Tab'
    }
    const presses = ['pointerdown', 'pointerup', 'pointercancel'] as const
    const moves = ['focusin', 'focusout'] as const
    for (const type of presses) window.addEventListener(type, onPointer, true)
    for (const type of moves) window.addEventListener(type, settle)
    window.addEventListener('keydown', onKey, true)
    settle()
    return () => {
      clearTimeout(timer)
      for (const type of presses) window.removeEventListener(type, onPointer, true)
      for (const type of moves) window.removeEventListener(type, settle)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [target])
  return target
}
