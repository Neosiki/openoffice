/**
 * Excel's ribbon never holds the keyboard: after a button the arrow keys and
 * typing go on in the sheet. Univer gives the focus back from its own buttons
 * (givingBackFocusElements in its layout service); this does it for the
 * header and the status bar, which are outside Univer.
 *
 * Only what the mouse did is taken back. Whoever walks the ribbon with Tab
 * stays on the button they pressed, and leaves it with Escape.
 */
import { isModalOpen } from './global-shortcuts'

const TEXT_FIELD =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"]'

/// A field to type in (or the color input behind "More Colors"), or a button
/// that opens a menu: the focus stays until the field or the menu is done with.
export function keepsFocus(target: Element): boolean {
  const field = target.closest('label')?.control ?? target
  if (field.closest(TEXT_FIELD)) return true
  const opener = target.closest('[aria-haspopup]')
  return opener !== null && opener.getAttribute('aria-expanded') !== 'true'
}

const focusIsLost = (): boolean =>
  document.activeElement === null || document.activeElement === document.body

/// For what the focus was in when it went away: a picked menu option, a deleted chart.
export function takeUpLostFocus(focusSheet: () => void): void {
  if (focusIsLost() && !isModalOpen()) focusSheet()
}

interface ChromeClick {
  readonly target: EventTarget
  readonly currentTarget: Element
  /// 0 for a press by the keyboard
  readonly detail: number
}

/// Runs after the button's own handler, which may have moved the focus itself.
export function giveBackFocusAfterClick(event: ChromeClick, focusSheet: () => void): void {
  const { target, currentTarget, detail } = event
  if (
    detail > 0 &&
    target instanceof Element &&
    currentTarget.contains(target) &&
    !keepsFocus(target) &&
    (focusIsLost() || currentTarget.contains(document.activeElement))
  ) {
    focusSheet()
  }
  // once the command is drawn
  requestAnimationFrame(() => takeUpLostFocus(focusSheet))
}

interface ChromeKey {
  readonly key: string
  readonly nativeEvent: { readonly isComposing: boolean }
}

/// Escape leaves the ribbon; Enter does from a field that is done (it blurred itself).
export function giveBackFocusAfterKey(event: ChromeKey, focusSheet: () => void): void {
  if (event.nativeEvent.isComposing) return
  if (event.key === 'Escape' || (event.key === 'Enter' && focusIsLost())) focusSheet()
}
