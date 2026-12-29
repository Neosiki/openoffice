/**
 * Recovery copies of a document and what was done to it (`@genoffice/mobile-bridge/recovery-edits`).
 *
 * Such a copy is two files: the document as it was opened, written once, and a log of the edits
 * that only grows (`src-tauri/src/storage/recovery.rs`). What is in the log is the editor's own
 * matter; here it is bytes, and the last piece of each addition says that a state is whole.
 */
import {
  encodeBase64,
  FILE_WHOLE_BYTES,
  FileContentDropped,
  filePieceBytes,
  withFileContent,
  type FileContentArgs,
  type StagedFile,
} from './file-content'
import { invokeMobileCommand, parseMobileCommandError, type MobileClient } from './transport'

export type RecoveryEditsClient = Pick<MobileClient, 'transport'>

/**
 * How long the native side is waited for alone, while it copies a document from its own file. After
 * that the page sends the bytes it has as well, and the first to be whole is taken: a file in the
 * cloud may have to be downloaded again, and an app behind others copies several times slower.
 */
export const DOCUMENT_COPY_WAIT_MS = 5000

export interface BeginRecoveryEditsInput {
  readonly docKey: string
  readonly sessionId: string
  /** The document as the page has it. The edits are about these bytes and no others. */
  readonly document: Uint8Array
  /** Asked before each piece: false ends it with `FileContentDropped`. */
  readonly wanted?: () => boolean
}

export interface AppendRecoveryEditsInput {
  readonly docKey: string
  readonly copyId: string
  /** Where the log ends as far as it is known to be whole; what lies after it is cut off. */
  readonly offset: number
  /** What to add. With its last byte the log holds a whole state. */
  readonly bytes: Uint8Array
  readonly title: string
  /** Asked before each piece: false ends it with `FileContentDropped`. */
  readonly wanted?: () => boolean
}

/**
 * Begins a new copy: the native side copies the document from its file, and is sent it where it
 * cannot or takes long. The copy before it stays until the first state of this one is written.
 */
export async function beginRecoveryEdits(
  client: RecoveryEditsClient,
  { docKey, sessionId, document, wanted = () => true }: BeginRecoveryEditsInput,
): Promise<{ copyId: string }> {
  const begin = (content: FileContentArgs) =>
    invokeMobileCommand<{ copyId: string }>(client.transport, 'mobile_recovery_begin', {
      docKey,
      ...content,
    })
  if (!wanted()) throw new FileContentDropped()
  if (document.byteLength <= FILE_WHOLE_BYTES) {
    return withFileContent(client, document, begin, { wanted })
  }
  const copy = copyOnNative(client, sessionId, document.byteLength)
  try {
    await copy.wait(DOCUMENT_COPY_WAIT_MS)
    if (!copy.staged()) {
      let givenUp = false
      let asked = false
      const beginOnce = (content: FileContentArgs) => {
        asked = true
        return begin(content)
      }
      const goOn = () => {
        givenUp = !wanted()
        return !givenUp && !copy.staged()
      }
      try {
        return await withFileContent(client, document, beginOnce, { wanted: goOn })
      } catch (err) {
        // The copy is as good when a piece could not be written, for want of room perhaps. Once the
        // native side was asked to begin, its answer stands.
        if (givenUp || asked || !copy.staged()) throw err
      }
    }
    const parts = copy.staged()
    if (!parts || !wanted()) throw new FileContentDropped()
    return await begin({ parts })
  } finally {
    copy.end()
  }
}

/** The document on its way from its file on the native side. `end` deletes it, now or when it comes. */
function copyOnNative(client: RecoveryEditsClient, sessionId: string, bytes: number) {
  let staged: StagedFile | null = null
  let ended = false
  const settled = invokeMobileCommand<StagedFile>(client.transport, 'mobile_parts_copy_document', {
    sessionId,
  }).then(
    (copied) => {
      if (ended || copied.bytes !== bytes) discardStaged(client, copied)
      else staged = copied
    },
    () => {},
  )
  return {
    /** The copy once it is whole and of the right length, else null. */
    staged: (): StagedFile | null => staged,
    /** Until it is there or has failed, but no longer than this. */
    wait: async (ms: number): Promise<void> => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms)
      })
      await Promise.race([settled, late])
      clearTimeout(timer)
    },
    end: (): void => {
      ended = true
      if (staged) discardStaged(client, staged)
    },
  }
}

function discardStaged(client: RecoveryEditsClient, { id }: StagedFile): void {
  void invokeMobileCommand(client.transport, 'mobile_parts_discard', { id }).catch(() => {})
}

/** Adds to the log; `state` goes with the last piece. Gives the new length of the log. */
export async function appendRecoveryEdits(
  client: RecoveryEditsClient,
  { docKey, copyId, offset, bytes, title, wanted = () => true }: AppendRecoveryEditsInput,
): Promise<number> {
  for (let done = 0; ;) {
    if (!wanted()) throw new FileContentDropped()
    const piece = bytes.subarray(done, done + filePieceBytes())
    const last = done + piece.byteLength >= bytes.byteLength
    const length = await invokeMobileCommand<{ bytes: number }>(
      client.transport,
      'mobile_recovery_append',
      {
        docKey,
        copyId,
        offset: offset + done,
        chunkBase64: encodeBase64(piece),
        ...(last ? { state: { format: 'pdf', title } } : {}),
      },
    )
    if (last) return length.bytes
    done += piece.byteLength
  }
}

/** The document of a copy, as it was opened. */
export const readRecoveryDocument = (
  client: RecoveryEditsClient,
  docKey: string,
): Promise<Uint8Array> => readRaw(client, 'mobile_recovery_read_document', docKey)

/** The log of a copy. An app that ended while it wrote may have left a piece after the last state. */
export const readRecoveryEdits = (
  client: RecoveryEditsClient,
  docKey: string,
): Promise<Uint8Array> => readRaw(client, 'mobile_recovery_read_edits', docKey)

async function readRaw(
  client: RecoveryEditsClient,
  command: string,
  docKey: string,
): Promise<Uint8Array> {
  const raw = await invokeMobileCommand<ArrayBuffer | Uint8Array | number[]>(
    client.transport,
    command,
    { docKey },
  )
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw)
}

/** That copy is gone, with a save or a deletion: a new one has to be begun. */
export const isUnknownRecoveryCopy = (err: unknown): boolean =>
  parseMobileCommandError(err).messageKey === 'mobile.recovery.unknownCopy'
