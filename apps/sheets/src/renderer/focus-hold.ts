/**
 * Univer makes the cell editor its current one with the first cell that is
 * selected (EditorBridgeService.setEditCell), and moves the document's focus
 * there without looking at who has it. That happens a moment after an opened
 * workbook can be used: what was typed by then into a field of the ribbon or a
 * dialog, a password for one, went on in a cell.
 *
 * The editor still becomes the current one, so the next click into the grid
 * finds everything ready. Only the keyboard stays where the person types.
 */
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY } from '@univerjs/core'
import type { IDisposable } from '@univerjs/core'
import { DocSelectionRenderService } from '@univerjs/docs-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import { isTextField } from './ribbon-focus'
import type { UniverRuntime } from './univer-state'

/// Someone types in a field outside the grid.
export function isTypedElsewhere(): boolean {
  const active = document.activeElement
  return active !== null && isTextField(active) && !active.closest('#univer-container')
}

/// Runs `select` while `editor` cannot take the focus from who types elsewhere.
export function selectWithoutFocus(
  editor: { focus(): void } | null | undefined,
  select: () => void,
): void {
  if (!editor || !isTypedElsewhere()) {
    select()
    return
  }
  // an own property over the method of the class; deleting it brings that back
  editor.focus = () => {}
  try {
    select()
  } finally {
    delete (editor as { focus?: () => void }).focus
  }
}

export function installFocusHold(runtime: UniverRuntime): IDisposable {
  const injector = runtime.univer.__getInjector()
  const bridge = injector.get(IEditorBridgeService)
  const renders = injector.get(IRenderManagerService)
  const setEditCell = bridge.setEditCell
  bridge.setEditCell = (cell) =>
    selectWithoutFocus(
      renders.getRenderById(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)?.with(DocSelectionRenderService),
      () => setEditCell.call(bridge, cell),
    )
  return {
    dispose: () => {
      bridge.setEditCell = setEditCell
    },
  }
}
