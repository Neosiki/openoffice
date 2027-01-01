import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Folders of the converters: `ieumoffice-work-<process id>-…`. An app that ends while a
 * converter runs leaves one with a whole document in it, so the next start takes it away.
 */

const FOLDER = /^ieumoffice-work-(?:(\d+)-)?/
/** No conversion takes so long: whoever has the number of its process now is another one */
const LEFT_AFTER_MS = 24 * 60 * 60_000

export interface TempFoldersDeps {
  /** The temporary folder of the system */
  dir: string
  isRunning?(pid: number): boolean
  log(message: string, error?: unknown): void
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0)
  } catch (error) {
    // there is one, only not of this person
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function createTempFolders({ dir, isRunning = isAlive, log }: TempFoldersDeps) {
  /** A converter that was just ended may hold it for a moment longer */
  const remove = (path: string) =>
    rm(path, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(
      (error: unknown) => log('[work] a temporary folder is left', error),
    )
  return {
    /** A new folder for `make`, gone after it */
    async withTempDir<T>(make: (dir: string) => Promise<T>): Promise<T> {
      const own = await mkdtemp(join(dir, `ieumoffice-work-${process.pid}-`))
      try {
        return await make(own)
      } finally {
        await remove(own)
      }
    },

    /** Removes those of apps that ended; another copy of the app may be at work in its own */
    async sweep(): Promise<void> {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const found = entry.isDirectory() ? FOLDER.exec(entry.name) : null
        if (!found) continue
        const path = join(dir, entry.name)
        const at = await stat(path).catch(() => null)
        const isOld = at !== null && Date.now() - at.mtimeMs > LEFT_AFTER_MS
        if (isOld || (found[1] && !isRunning(Number(found[1])))) await remove(path)
      }
    },
  }
}
