/**
 * A ribbon command pressed while a cell is being typed in. Univer lays the
 * stored cell over the open editor whenever the cell changes, so centering or
 * filling it dropped what was typed, and inserting a row put it elsewhere.
 * What was typed goes into the cell first, then the command runs on it.
 */
import { DeviceInputEventType } from '@univerjs/engine-render'
import { SetCellEditVisibleOperation } from '@univerjs/sheets-ui'

import { READING_COMMANDS } from './save-edit-gate'
import type { UniverRuntime } from './univer-state'

/// These work inside the open editor (on the selected characters, on its text
/// or its own history), or leave the cells alone. Everything else ends the
/// typing: a command missing here costs an Enter, not the text.
const WITHIN_EDITOR =
  /^(?:(?:bold|italic|underline|strike|superscript|subscript|copy|cut|paste|undo|redo|redo-or-repeat|insert-symbol|watch-window)$|font-|zoom|toggle-|calc|page-(?:row|col):|spellcheck-toggle|error:)/

export function endsTyping(command: string): boolean {
  return !WITHIN_EDITOR.test(command) && !READING_COMMANDS.has(command)
}

/**
 * Commits the open cell and stays on it. The facade's endEditing is an Enter:
 * it moves the selection down, and the command would run on the cell below.
 */
export async function commitTypingInPlace(runtime: UniverRuntime | null): Promise<boolean> {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!runtime || !workbook) return false
  runtime.univerAPI.syncExecuteCommand(SetCellEditVisibleOperation.id, {
    visible: false,
    eventType: DeviceInputEventType.PointerDown,
    unitId: workbook.getId(),
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  return !workbook.isCellEditing()
}

/// Commands of one press (Format Cells sends several) wait for the same commit
/// and then run in their order; none runs when the cell refuses its text.
export function createTypingFirst(
  isTyping: () => boolean,
  commit: () => Promise<boolean>,
): (command: string, run: () => void) => void {
  let committing: Promise<boolean> | null = null
  return (command, run) => {
    if (!endsTyping(command) || !(committing || isTyping())) {
      run()
      return
    }
    committing ??= commit().finally(() => {
      committing = null
    })
    void committing.then((committed) => {
      if (committed) run()
    })
  }
}
