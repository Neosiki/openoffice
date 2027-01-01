/**
 * Univer moves the focus to its cell editor whenever it sees fit: several times
 * while a workbook opens, and again when it is rendered anew. It does not know
 * about our dialogs, so what is being typed in one of them (a password, for
 * instance) would go on in a cell. While a dialog covers the sheet the editor
 * waits, and takes the focus once the dialog is gone if nothing else has it.
 */
import { DocSelectionRenderService } from '@univerjs/docs-ui'
import { focusIsLost, isModalOpen } from './global-shortcuts'

interface FocusService {
  focus(): void
}

/// Exported for tests
export function holdFocusForModal(proto: FocusService): void {
  const takeFocus = proto.focus
  /// The last editor that asked; one wait is enough for all of them
  let waiting: (() => void) | null = null

  const goOn = (): void => {
    if (isModalOpen()) {
      requestAnimationFrame(goOn)
      return
    }
    const goToEditor = waiting
    waiting = null
    // the dialog gives the focus back to its opener, where there still is one
    if (goToEditor && focusIsLost()) goToEditor()
  }

  proto.focus = function (this: FocusService): void {
    if (!isModalOpen()) {
      takeFocus.call(this)
      return
    }
    if (!waiting) requestAnimationFrame(goOn)
    waiting = () => takeFocus.call(this)
  }
}

let installed = false

export function installModalFocus(): void {
  if (installed) return
  installed = true
  holdFocusForModal(DocSelectionRenderService.prototype)
}
