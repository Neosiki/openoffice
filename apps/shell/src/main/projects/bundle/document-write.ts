import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import type { AlignerDeps } from './aligner'
import { standing, type StandingAsk, type StandingDeps } from './standing'

/**
 * Replacing a document a person may have open, and telling the windows. An alignment, a
 * taking back and its undoing all write through here.
 */

export type WriterDeps = StandingDeps &
  Pick<AlignerDeps, 'openPathsOf' | 'reopenFile' | 'noteWritten' | 'log' | 'writeFile'> & {
    reader: Pick<AlignerDeps['reader'], 'hashOf'>
  }

export type Replaced =
  | { written: true }
  | {
      written: false
      why: DocumentRefusal
      /** The file is known to hold what it held; false when nobody could tell */
      untouched: boolean
    }

/** What came of opening a written document anew */
export interface ShownAnew {
  /** An open tab still shows the text of before */
  stuck: boolean
  /** An editor's save that was already waiting wrote its own text over the new one */
  overwritten: boolean
}

/** Thrown at the last look before the file is replaced */
class NotNow extends Error {
  /** Who holds the file may let go of it in a moment: the write tries once more */
  readonly code: string | undefined

  constructor(readonly why: DocumentRefusal) {
    super(why)
    this.code = why === 'locked' ? 'EBUSY' : undefined
  }
}

/** Two spellings with one key are one lock, and taking it twice would never end */
function lockKey(path: string): string {
  const absolute = resolve(path)
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}

function stampOf(path: string): string | null {
  try {
    const { ino, mtimeMs, size } = statSync(path)
    return `${ino}:${mtimeMs}:${size}`
  } catch {
    return null
  }
}

/** Why a failed write failed, as the person is told */
function failure(error: unknown): DocumentRefusal {
  const code = (error as NodeJS.ErrnoException).code ?? ''
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES' ? 'locked' : 'write-failed'
}

export class DocumentWriter {
  constructor(private readonly deps: WriterDeps) {}

  /**
   * Runs `task` as one turn of the document's write lock, which the editors' saves take
   * under the spelling their tab has: all of those are held, in one order for everybody.
   */
  async locked<T>(path: string, task: () => Promise<T>): Promise<T> {
    const holding = (
      paths: ReadonlyMap<string, string>,
      at: number,
    ): Promise<{ value: T } | null> => {
      const next = [...paths.values()][at]
      if (next !== undefined) {
        return withDocumentWriteLock(next, () => holding(paths, at + 1))
      }
      // a tab opened it under another spelling while this waited: begin again with that one
      const isHeld = [...this.spellings(path).keys()].every((key) => paths.has(key))
      return isHeld ? task().then((value) => ({ value })) : Promise.resolve(null)
    }
    for (;;) {
      const done = await holding(this.spellings(path), 0)
      if (done) return done.value
    }
  }

  private spellings(path: string): Map<string, string> {
    const all = [path, ...this.deps.openPathsOf(path)].map((one) => [lockKey(one), one] as const)
    return new Map(all.sort(([a], [b]) => (a < b ? -1 : Number(a > b))))
  }

  /**
   * Puts `next` in place of the document, which has to hold `was` and to be allowed until the
   * moment before. Call it inside `locked`. Never rejects.
   */
  async replace(
    ask: StandingAsk,
    was: string,
    next: { bytes: Uint8Array; hash: string },
  ): Promise<Replaced> {
    const { path } = ask.document
    const { reader } = this.deps
    try {
      await this.deps.writeFile(path, next.bytes, async () => {
        const stamp = stampOf(path)
        const hash = await reader.hashOf(path)
        const why = await standing(this.deps, ask)
        if (why) throw new NotNow(why)
        if (hash === null) throw new NotNow('locked')
        if (hash !== was || stampOf(path) !== stamp) throw new NotNow('changed-since')
      })
      return { written: true }
    } catch (error) {
      if (error instanceof NotNow) return { written: false, why: error.why, untouched: true }
      this.deps.log('[bundle] a document could not be written', error)
      const hash = await reader.hashOf(path).catch(() => null)
      if (hash === next.hash) return { written: true }
      return { written: false, why: failure(error), untouched: hash === was }
    }
  }

  /** After the lock is let go: every tab reads the file anew, before anything slow is done */
  async showAnew(path: string, hash: string): Promise<ShownAnew> {
    const stuck = await this.reopen(path)
    // a save that waited for the lock has had its turn once the lock is ours again
    const now = await this.locked(path, () => this.deps.reader.hashOf(path)).catch(() => null)
    if (now === null || now === hash) return { stuck, overwritten: false }
    return { stuck: await this.reopen(path), overwritten: true }
  }

  private async reopen(path: string): Promise<boolean> {
    let stuck: boolean
    try {
      stuck = (await this.deps.reopenFile(path)) === 'stuck'
    } catch (error) {
      this.deps.log('[bundle] a written document could not be opened anew', error)
      stuck = true
    }
    try {
      this.deps.noteWritten(path)
    } catch (error) {
      this.deps.log('[bundle] a written document could not be announced', error)
    }
    return stuck
  }
}
