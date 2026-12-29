// The recordings of the open PDF as they are now: the file's with the unsaved changes on top.
import type { EditSnapshot } from '../../../../../../../pdf/src/renderer/edit-state'
import type { RecordingInfo } from '../../../../../../../pdf/src/shared/ipc'

export function recordingsNow(
  edits: Pick<EditSnapshot, 'recordings'>,
  saved: readonly RecordingInfo[],
): RecordingInfo[] {
  const { added = [], removed = [], renamed = [] } = edits.recordings ?? {}
  const gone = new Set(removed)
  const names = new Map(renamed.map(({ id, name }) => [id, name]))
  const own = new Set(added.map(({ id }) => id))
  return [...saved.filter(({ id }) => !gone.has(id) && !own.has(id)), ...added].map(
    ({ id, name, createdMs, durationMs }) => ({
      id,
      name: names.get(id) ?? name,
      createdMs,
      durationMs,
    }),
  )
}
