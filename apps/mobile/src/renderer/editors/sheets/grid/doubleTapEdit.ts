/**
 * Opening a cell with two taps.
 *
 * Univer opens it on its own double click, which on a phone seldom comes about: both lifts must be
 * within 2 px of each other, and the second must not meet anything above the sheet, where the first
 * one has just put the corner handles of the selection. Those take the outer 20 px of the cell, more
 * than half of an ordinary one and all of a narrow one. So Univer's double click is refused and the
 * gesture layer's (gestureLayer.ts) opens the cell, by the same command.
 */
import { DeviceInputEventType } from '@univerjs/engine-render'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

export interface DoubleTapEdit {
  /** Opens the editor of the selected cell, unless something refuses it (BeforeSheetEditStart). */
  open(): void
  /** Whether an edit about to start is one of Univer's own double clicks. */
  isUniversOwn(eventType: DeviceInputEventType | undefined): boolean
}

export function createDoubleTapEdit(runtime: UniverRuntime): DoubleTapEdit {
  let opening = false
  return {
    open() {
      opening = true
      try {
        runtime.univerAPI.getActiveWorkbook()?.startEditing()
      } finally {
        opening = false
      }
    },
    isUniversOwn: (eventType) => eventType === DeviceInputEventType.Dblclick && !opening,
  }
}
