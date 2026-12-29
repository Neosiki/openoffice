import { open, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { tempPathBeside } from '@genoffice/electron-utils/atomic-write'

export { atomicCopyFile } from '@genoffice/electron-utils/atomic-write'

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
// cloud-sync folders, AV locks and fsync-less filesystems refuse the flush after a
// successful write; that only weakens power-loss durability, so the save proceeds
const TOLERATED_SYNC_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'EINVAL', 'ENOSYS'])
const RENAME_RETRIES = 4
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/// Not the electron-utils helper: that one falls back to an in-place write, this
/// one must leave the destination untouched on failure (export-atomicity.test.ts).
/// `beforeReplace` runs when the new bytes are on disk beside the destination and
/// nothing slow is left to do, and again before every further try: what it looked at
/// may be another file by then. Throwing there keeps the destination as it is; an
/// error with the code of a held file (`EBUSY`) is tried again like that of the rename.
export function atomicWriteFile(
  filePath: string,
  data: Uint8Array,
  beforeReplace?: () => Promise<void>,
): Promise<void> {
  return viaTemp(filePath, (tmp) => writeFile(tmp, data), beforeReplace)
}

async function viaTemp(
  filePath: string,
  fill: (tmp: string) => Promise<void>,
  beforeReplace?: () => Promise<void>,
): Promise<void> {
  const tmp = tempPathBeside(filePath)
  try {
    await fill(tmp)
    await fsyncPath(tmp)
    for (let attempt = 0; ; attempt += 1) {
      try {
        await beforeReplace?.()
        await rename(tmp, filePath)
        // the rename is only durable once the directory entry is flushed; opening
        // a directory fails on Windows, where NTFS journals the rename itself
        if (process.platform !== 'win32') await fsyncPath(dirname(filePath), true)
        return
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? ''
        if (!RETRYABLE_RENAME_CODES.has(code) || attempt >= RENAME_RETRIES) throw error
        await sleep(50 * 2 ** attempt)
      }
    }
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

async function fsyncPath(path: string, tolerateAll = false): Promise<void> {
  const tolerated = (error: unknown) =>
    tolerateAll || TOLERATED_SYNC_CODES.has((error as NodeJS.ErrnoException).code ?? '')
  let handle
  try {
    handle = await open(path, 'r')
  } catch (error) {
    if (tolerated(error)) return
    throw error
  }
  try {
    await handle.sync()
  } catch (error) {
    if (!tolerated(error)) throw error
  } finally {
    await handle.close()
  }
}
