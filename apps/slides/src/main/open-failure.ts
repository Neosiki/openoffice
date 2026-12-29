/**
 * Why a deck did not open, told apart so that the tab can say it. The readers' own messages are
 * English and name parts and byte counts: they go to the log, not to the person who opened the file.
 */
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import type { OpenFailure, OpenFailureReason } from '../shared/ipc'

export function openFailureReason(error: unknown): OpenFailureReason {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT') return 'missing'
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return 'blocked'
  // readFile stops at 2 GiB
  if (code === 'ERR_FS_FILE_TOO_LARGE') return 'too-large'
  const text = error instanceof Error ? error.message : String(error)
  // the package limits (zip-gate, pptx-engine), a zip64 container, a buffer V8 would not allocate
  if (/\blimit\b|zip64|allocation failed|invalid array buffer length/i.test(text)) {
    return 'too-large'
  }
  return 'damaged'
}

export async function openFailure(path: string, reason: OpenFailureReason): Promise<OpenFailure> {
  const sizeBytes = await stat(path).then(
    (s) => s.size,
    () => null,
  )
  return { failed: true, name: basename(path), sizeBytes, reason }
}
