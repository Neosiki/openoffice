// The recovery copy of one open PDF on the device: the document once, and a log of the edits that
// grows with each write. A copy that is gone (saved, undone, deleted) is begun anew with the next.
import type { RecoveryCopyWrite } from '../../../../../../../pdf/src/renderer/recovery/copy-scheduler'
import { FILE_WHOLE_BYTES, FileContentDropped } from '@genoffice/mobile-bridge/file-content'
import { parseMobileCommandError } from '@genoffice/mobile-bridge/transport'
import {
  appendRecoveryEdits,
  beginRecoveryEdits,
  isUnknownRecoveryCopy,
  type RecoveryEditsClient,
} from '@genoffice/mobile-bridge/recovery-edits'
import { RecoveryOutdated } from '../../../../recoveryOrder'
import { breather } from '../breather'
import type { EditLog } from './editLog'
import { createPendingEditsLog, pendingEditsState, type PendingEdits } from './pendingEdits'

/**
 * Between two copies of a large document, so that writing and undoing in turn does not write it each
 * time. A small one goes with its command and is copied whenever that is needed.
 */
export const DOCUMENT_REST_MS = 30_000
/** A log this long, and four times as long as what is still in use, is begun anew. */
export const LOG_LARGE_BYTES = 32 << 20
const LOG_WASTE = 4

export interface RecoveryCopyInput {
  readonly client: RecoveryEditsClient
  readonly docKey: string
  readonly sessionId: string
  readonly title: string
  /** The bytes the edits are about */
  readonly document: Uint8Array
  /** The edits right now, asked for again when the document is there; null when there are none. */
  readonly pending: () => Promise<PendingEdits | null>
  /** The app goes away: a document is copied without a rest. */
  readonly flush: boolean
  /** False once the copy would be of no use (a save began). */
  readonly wanted: () => boolean
}

export interface RecoveryCopy {
  /** A state of this document is on the device. */
  readonly written: boolean
  /** How long until a large document may be copied again; a write before that is `skipped`. */
  restLeft(): number
  /** The copy is gone, or is about to be: the next write begins a new one. */
  forget(): void
  write(input: RecoveryCopyInput): Promise<RecoveryCopyWrite>
}

interface Begun {
  readonly docKey: string
  readonly copyId: string
  readonly document: Uint8Array
  readonly log: EditLog
  /** In place of one the device had lost */
  readonly replaces: boolean
}

const outgrown = ({ log }: Begun) =>
  log.length > LOG_LARGE_BYTES && log.length > LOG_WASTE * log.live

/** The device does not have the log this one goes on from: no write to it can succeed any more. */
const isLost = (err: unknown) =>
  isUnknownRecoveryCopy(err) ||
  parseMobileCommandError(err).messageKey === 'mobile.recovery.outOfOrder'

export function createRecoveryCopy(now: () => number = () => Date.now()): RecoveryCopy {
  let begun: Begun | null = null
  let beganAt = Number.NEGATIVE_INFINITY

  const append = async (to: Begun, input: RecoveryCopyInput): Promise<RecoveryCopyWrite> => {
    const pending = await input.pending()
    if (!pending) return 'superseded'
    const { breathe, done } = breather()
    try {
      // nobody looks at the screen of an app that is behind others, and it may end any moment
      const hidden = () => document.visibilityState === 'hidden'
      const addition = await to.log.add(pendingEditsState(pending), () =>
        hidden() ? undefined : breathe(),
      )
      await appendRecoveryEdits(input.client, {
        docKey: to.docKey,
        copyId: to.copyId,
        offset: to.log.length,
        bytes: addition.bytes,
        title: input.title,
        wanted: () => begun === to && input.wanted(),
      })
      addition.taken()
      return 'written'
    } finally {
      done()
    }
  }

  const restLeft = () => Math.max(0, beganAt + DOCUMENT_REST_MS - now())

  const attempt = async (
    input: RecoveryCopyInput,
    replaces = false,
  ): Promise<RecoveryCopyWrite> => {
    const { client, docKey, sessionId, document, wanted } = input
    const small = document.byteLength <= FILE_WHOLE_BYTES
    const mayBegin = small || input.flush || replaces || restLeft() === 0
    const fits = begun?.docKey === docKey && begun.document === document
    // going on is soon done, which matters most when the app goes away
    const anew = begun && outgrown(begun) && mayBegin && !input.flush
    if (begun && fits && !anew) return append(begun, input)
    begun = null
    if (!mayBegin) return 'skipped'
    if (!(await input.pending())) return 'superseded'
    beganAt = now()
    const { copyId } = await beginRecoveryEdits(client, { docKey, sessionId, document, wanted })
    if (!wanted()) return 'superseded'
    begun = { docKey, copyId, document, log: createPendingEditsLog(), replaces }
    return append(begun, input)
  }

  return {
    restLeft,
    get written() {
      return begun !== null && begun.log.length > 0
    },
    forget() {
      begun = null
    },
    async write(input) {
      try {
        try {
          return await attempt(input)
        } catch (err) {
          if (!isLost(err)) throw err
          // one that was begun for this and is lost again soon: something is wrong with the device,
          // and the document would go there every time
          const again = begun?.replaces && restLeft() > 0
          begun = null
          if (again) throw err
          return await attempt(input, true)
        }
      } catch (err) {
        // it gave way to a save or a deletion: nothing failed
        if (err instanceof FileContentDropped || err instanceof RecoveryOutdated)
          return 'superseded'
        throw err
      }
    },
  }
}
