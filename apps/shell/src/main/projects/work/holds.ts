import type { WaitsForDocument } from '@genoffice/project-store/work-api'
import type { WorkEntry } from './board'
import type { Kept } from './line'
import type { HeldBy } from './types'

/**
 * Documents that exist and are not free: somebody has changes in one that are not saved, or
 * another program holds it. Work on one waits without a place until the app says that something
 * changed. Of some of them the app hears nothing, so those are looked at again and again.
 */

/**
 * Nobody can be sure to hear when these are over: another program let go, a recovery copy was
 * decided about, or a document has no changes any more. Of a save the app hears, but Word's page
 * still answers that it has changes then, and a page that is busy answers the same
 */
const LOOKED_AT: ReadonlySet<WaitsForDocument> = new Set<WaitsForDocument>([
  ...(['held', 'recovery', 'unsaved'] as const),
])
/** How long a document one of these keeps is left alone before it is looked at again (tunable) */
export const HELD_LOOK_MS = 5_000
/** A disk that does not answer must not keep all other work waiting for longer than this (tunable) */
export const ASK_LIMIT_MS = 5_000
/** A document whose save was told is looked at once more after so long (tunable) */
export const SAVED_LOOK_MS = 500

export interface HoldsDeps {
  heldBy: HeldBy
  /** The work on a document as long as it waits */
  waiting(id: string): WorkEntry | null
  /** Calls back once; the result calls it off */
  after(ms: number, call: () => void): () => void
  /** Something else keeps the document than before */
  kept(entry: WorkEntry, reason: WaitsForDocument): void
  /** It is known now whether a document may go on */
  look(): void
  log(message: string, error?: unknown): void
}

export class DocumentHolds {
  private readonly reasons = new Map<string, WaitsForDocument>()
  private readonly asking = new Map<string, object>()
  /** Found free a moment ago: holds for one look only */
  private readonly free = new Set<string>()
  private callOff: (() => void) | null = null
  private count = 0

  constructor(private readonly deps: HoldsDeps) {}

  get all(): Kept {
    return this.reasons
  }

  /** How often the app said that something changed. What was found out before may be over */
  get news(): number {
    return this.count
  }

  /** Whether work on the document may begin at this moment. If not, `look` comes once it is known */
  mayBegin(entry: WorkEntry): boolean {
    if (this.free.has(entry.job.id)) return true
    this.ask(entry)
    return false
  }

  /** `since`: `news` before this was found out */
  keep(entry: WorkEntry, reason: WaitsForDocument, since: number): void {
    this.note(entry, reason)
    if (since !== this.count) this.ask(entry)
  }

  /** The app says that something changed: a document was saved, a tab was closed, a run ended */
  freed(): void {
    this.count += 1
    this.callOff?.()
    this.callOff = null
    this.watch(SAVED_LOOK_MS)
    this.askAgain(() => true)
  }

  /** Forgets those that do not wait any more */
  tidy(): void {
    for (const id of this.reasons.keys()) {
      if (!this.deps.waiting(id)) this.reasons.delete(id)
    }
    this.watch()
  }

  close(): void {
    this.reasons.clear()
    this.asking.clear()
    this.watch()
  }

  private ask(entry: WorkEntry): void {
    const { projectId, job } = entry
    const { id, base } = job
    if (base === undefined || this.asking.has(id)) return
    const asked = {}
    const since = this.count
    this.asking.set(id, asked)
    const settle = (reason: WaitsForDocument | null): void => {
      if (this.asking.get(id) !== asked) return
      this.asking.delete(id)
      stopWaiting()
      const now = this.deps.waiting(id)
      if (now && reason) {
        if (since === this.count) this.note(now, reason)
        else this.ask(now)
        return
      }
      this.reasons.delete(id)
      this.watch()
      if (now) this.free.add(id)
      this.deps.look()
      this.free.delete(id)
    }
    const stopWaiting = this.deps.after(ASK_LIMIT_MS, () => settle('held'))
    void Promise.resolve()
      .then(() => this.deps.heldBy(projectId, base))
      .then(settle, (error: unknown) => {
        this.deps.log('[work] nobody can say whether a document is free', error)
        settle('held')
      })
  }

  private note(entry: WorkEntry, reason: WaitsForDocument): void {
    const { id } = entry.job
    const isNew = this.reasons.get(id) !== reason
    this.reasons.set(id, reason)
    this.watch()
    if (!isNew) return
    this.deps.kept(entry, reason)
    // others may go ahead of it
    this.deps.look()
  }

  private askAgain(which: (reason: WaitsForDocument) => boolean): void {
    for (const [id, reason] of [...this.reasons]) {
      const entry = which(reason) ? this.deps.waiting(id) : null
      if (entry) this.ask(entry)
    }
  }

  private watch(ms = HELD_LOOK_MS): void {
    if (![...this.reasons.values()].some((reason) => LOOKED_AT.has(reason))) {
      this.callOff?.()
      this.callOff = null
      return
    }
    this.callOff ??= this.deps.after(ms, () => {
      this.callOff = null
      this.askAgain((reason) => LOOKED_AT.has(reason))
    })
  }
}
