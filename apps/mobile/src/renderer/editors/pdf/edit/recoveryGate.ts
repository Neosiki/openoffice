// When a recovery copy is written. App calls `writeRecovery` about 2 s after each change, every
// 30 s while unsaved and when the app goes behind others; this gate decides per call whether a copy
// is due. One is only what was done since the last (`recovery/`), so it may come often: when the
// person pauses, and without a pause ten seconds after the first change it is behind with. A failed
// write is left alone for a while and then tried again; copies are never turned off. When the app
// goes to the background a due copy is written without waiting for anything.
import {
  RECOVERY_COPY_BACKOFF_TICKS,
  RECOVERY_COPY_IDLE_MS,
  RECOVERY_COPY_INTERVAL_MS,
  type RecoveryCopyWrite,
} from '../../../../../../pdf/src/renderer/recovery/copy-scheduler'

/** The most that is written without a pause before it is in a copy. */
export const RECOVERY_BEHIND_MS = 10_000

export interface RecoveryGateOptions {
  readonly now?: () => number
  /** What is pending at the start is in a copy already (a document restored from one). */
  readonly copied?: boolean
}

export interface RecoveryGate {
  /** The edits changed (counts as input). */
  bump(): void
  /** The copy was deleted or made pointless (a save): the next due call writes again if still edited. */
  invalidate(): void
  /** A copy cannot wait for a pause any more. */
  overdue(): boolean
  /** Whether a copy should be written now. `flush`: the app is going away, skip the pause. */
  due(input: { readonly busy: boolean; readonly flush?: boolean }): boolean
  /** Runs one copy write and records its outcome. `reading` is called as it reads the edits. */
  run(write: (reading: () => void) => Promise<RecoveryCopyWrite>): Promise<RecoveryCopyWrite>
}

export function createRecoveryGate(options: RecoveryGateOptions = {}): RecoveryGate {
  const now = options.now ?? (() => Date.now())
  const backoffMs = RECOVERY_COPY_BACKOFF_TICKS * RECOVERY_COPY_INTERVAL_MS

  let revision = 0
  let copied: number | null = options.copied ? 0 : null
  let lastInputAt = Number.NEGATIVE_INFINITY
  /** When the first change was made that no copy has. */
  let behindSince: number | null = null
  let blockedUntil = Number.NEGATIVE_INFINITY
  let writing = false

  const overdue = () =>
    !writing &&
    behindSince !== null &&
    now() >= blockedUntil &&
    now() - behindSince >= RECOVERY_BEHIND_MS

  return {
    bump() {
      revision += 1
      lastInputAt = now()
      behindSince ??= lastInputAt
    },
    invalidate() {
      copied = null
    },
    overdue,
    due({ busy, flush = false }) {
      if (writing || busy || revision === copied) return false
      if (flush) return true
      if (now() < blockedUntil) return false
      return now() - lastInputAt >= RECOVERY_COPY_IDLE_MS || overdue()
    },
    async run(write) {
      let read = revision
      let readAt = now()
      writing = true
      let result: RecoveryCopyWrite
      try {
        result = await write(() => {
          read = revision
          readAt = now()
        })
      } catch {
        result = 'failed'
      } finally {
        writing = false
      }
      if (result === 'written') {
        copied = read
        behindSince = revision === read ? null : readAt
      } else if (result === 'failed') blockedUntil = now() + backoffMs
      return result
    },
  }
}
