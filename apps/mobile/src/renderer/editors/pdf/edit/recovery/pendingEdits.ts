// The pending edits of a PDF as the log of a recovery copy holds them: the edits, what a save
// needs besides them, and when each pen stroke was written, which the save groups strokes by.
import { initInkEngine } from '@genoffice/ink-engine'
import type { EditSnapshot } from '../../../../../../../pdf/src/renderer/edit-state'
import type { LocalDrawing } from '../../../../../../../pdf/src/renderer/DrawLayer'
import { inkTimingOf, recordInkTiming } from '../../../../../../../pdf/src/renderer/ink/ink-group'
import { emptyEditSnapshot } from '../editStore'
import type { PdfRequestExtras } from '../types'
import { createEditLog, readEditLog, type EditLog, type LogState } from './editLog'
import type { Loggable } from './values'

/** The edits of a document and the rest of what a save of them is made from. */
export interface PendingEdits {
  readonly edits: EditSnapshot
  readonly extras: PdfRequestExtras
}

const inputOf = (item: object) => (item as Partial<LocalDrawing>).input

export const createPendingEditsLog = (): EditLog =>
  createEditLog((item) => {
    const input = inputOf(item)
    const time = input && inkTimingOf(input as LocalDrawing['input'])
    return time && { ink: [time.startMs, time.endMs] }
  })

export function pendingEditsState({ edits, extras }: PendingEdits): LogState {
  // fails to compile when a value the log cannot hold comes into the edits
  const held: Loggable<PendingEdits> = { edits, extras }
  return { edits: held.edits, extras: held.extras }
}

/** What the log of a recovery copy says was pending. Throws when it cannot be read. */
export async function readPendingEdits(log: Uint8Array): Promise<PendingEdits> {
  const times: { readonly input: LocalDrawing['input']; readonly ink: [number, number] }[] = []
  const { edits, extras } = readEditLog(log, (item, aside) => {
    const { ink } = aside as { ink?: [number, number] }
    const input = inputOf(item)
    if (ink && input) times.push({ input, ink })
  }) as Partial<PendingEdits>
  if (times.length > 0) {
    // a save groups the strokes that have a time, with the engine: nobody has taken up a pen yet to
    // load it. Without it each stroke is saved for itself.
    const ready = await initInkEngine().then(
      () => true,
      () => false,
    )
    if (ready) for (const { input, ink } of times) recordInkTiming(input, ...ink)
  }
  return { edits: { ...emptyEditSnapshot(), ...edits }, extras: { ...extras } }
}
