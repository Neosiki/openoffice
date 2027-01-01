import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import type { AlignerDeps } from './aligner'
import { standing, type StandingAsk, type StandingDeps } from './standing'

/**
 * Replacing a document a person may have open, and telling the windows. An alignment, what an
 * AI changed, a taking back and its undoing all write through here.
 */

export type WriterDeps = StandingDeps &
  Pick<
    AlignerDeps,
    'openPathsOf' | 'reopenFile' | 'noteWritten' | 'aligning' | 'log' | 'writeFile'
  > & {
    reader: Pick<AlignerDeps['reader'], 'hashOf'>
  }

export type Replaced =
  | { written: true }
  | {
      written: false
      why: DocumentRefusal
      /** The file is known to hold what it held; false when nobody could tell */
      untouched: boolean
      /** The folder takes no new file: waiting for another program would not help */
      denied?: true
    }

export interface WrittenChange {
  /** Of what was written */
  hash: string
  /** What the document held */
  before: Uint8Array
  /** As for `replace` */
  isAligning?: boolean
}

/** What became of a change once the tabs were told of it */
export type Became =
  /** `stuck`: an open tab still shows the text of before */
  | { status: 'in'; stuck: boolean }
  /** An editor saved its own text over it */
  | { status: 'overwritten' }
  /** Somebody had begun to write on the text of before: the document holds that again */
  | { status: 'taken-out'; why: DocumentRefusal }

/** What the person is told of one that did not last */
export const whyNotIn = (became: Exclude<Became, { status: 'in' }>): DocumentRefusal =>
  became.status === 'taken-out' ? became.why : 'changed-since'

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

/** The new bytes are written beside the document first: only that opens a file by its name */
function isDenied(error: unknown): boolean {
  const { code = '', syscall } = error as NodeJS.ErrnoException
  return syscall === 'open' && (code === 'EPERM' || code === 'EACCES')
}

export class DocumentWriter {
  /** The last of those who change a document, by the key of its lock; none of them rejects */
  private readonly turns = new Map<string, Promise<void>>()

  constructor(private readonly deps: WriterDeps) {}

  /**
   * One change of a document by the app at a time, from its write to the end of its record. Only
   * then does `settle` meet no text but that of an editor: another change of the app builds on
   * this one, and would look like a save that lost it. Saves do not wait for a turn: they take
   * the write lock only, which is taken inside of the turn, never around it.
   */
  async inTurn<T>(path: string, task: () => Promise<T>): Promise<T> {
    const key = lockKey(path)
    const mine = (this.turns.get(key) ?? Promise.resolve()).then(task)
    const ended = mine.then(
      () => undefined,
      () => undefined,
    )
    this.turns.set(key, ended)
    try {
      return await mine
    } finally {
      if (this.turns.get(key) === ended) this.turns.delete(key)
    }
  }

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
   * moment before. Call it inside `locked`. Never rejects. `isAligning`: only shared values are
   * other ones then, which no AI chose and no person wrote.
   */
  async replace(
    ask: StandingAsk,
    was: string,
    next: { bytes: Uint8Array; hash: string },
    isAligning = false,
  ): Promise<Replaced> {
    const follow = isAligning ? await this.aligning(ask) : null
    const replaced = await this.put(ask, was, next)
    if (replaced.written) await follow?.()
    return replaced
  }

  /** What to call right after the write. Neither of the two rejects */
  private async aligning({ projectId, document }: StandingAsk) {
    try {
      const follow = await this.deps.aligning?.(projectId, document.relPath)
      return async () => {
        await follow?.().catch((error: unknown) => {
          this.deps.log('[bundle] an aligned document could not be followed', error)
        })
      }
    } catch (error) {
      this.deps.log('[bundle] nobody hears of an aligned document', error)
      return null
    }
  }

  private async put(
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
      const denied = isDenied(error) && { denied: true as const }
      return { written: false, why: failure(error), untouched: hash === was, ...denied }
    }
  }

  /**
   * After the lock is let go, still inside the turn: every tab reads the file anew, before
   * anything slow is done. A tab that could not may be one that somebody just began to write in.
   * It shows the text of before, and its save would lose the change without a word: the document
   * gets the bytes of before back then, as if the change had come a moment later. Never rejects.
   */
  async settle(ask: StandingAsk, change: WrittenChange): Promise<Became> {
    const { path } = ask.document
    const stuck = await this.reopen(path)
    const why = stuck ? await this.standingNow(ask) : null
    if (why && (await this.putBack(ask, change))) return { status: 'taken-out', why }
    // last: a save that came before the tab was asked, or that waited for the lock, is seen here
    const now = await this.locked(path, () => this.deps.reader.hashOf(path)).catch(() => null)
    if (now === null || now === change.hash) return { status: 'in', stuck }
    await this.reopen(path)
    return { status: 'overwritten' }
  }

  private async standingNow(ask: StandingAsk): Promise<DocumentRefusal | null> {
    try {
      return await standing(this.deps, ask)
    } catch (error) {
      this.deps.log('[bundle] nobody can say whether a document may be written', error)
      return null
    }
  }

  /**
   * Puts back what the document held before the app wrote it, though somebody has it open: that
   * one works on the text of before. False when it holds something else by now, or cannot be
   * written
   */
  private async putBack(
    ask: StandingAsk,
    { hash: was, before, isAligning }: WrittenChange,
  ): Promise<boolean> {
    const { path } = ask.document
    try {
      await this.locked(path, async () => {
        const follow = isAligning ? await this.aligning(ask) : null
        await this.deps.writeFile(path, before, async () => {
          const stamp = stampOf(path)
          const hash = await this.deps.reader.hashOf(path)
          if (hash !== was || stampOf(path) !== stamp) throw new NotNow('changed-since')
        })
        await follow?.()
      })
      this.deps.noteWritten(path)
      return true
    } catch (error) {
      if (!(error instanceof NotNow)) {
        this.deps.log('[bundle] a document could not be put back', error)
      }
      return false
    }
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
