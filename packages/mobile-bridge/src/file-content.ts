/**
 * The contents of a file on their way to the native side (`@genoffice/mobile-bridge/file-content`).
 *
 * A message to the native side is one string, and the page stands still while it is made and handed
 * over: two seconds for a file of 47 MB, in the middle of a stroke when it is a recovery copy. So a
 * large file goes in pieces that are put together in the app's cache folder
 * (`src-tauri/src/storage/parts.rs`), and the command that writes it is given the number of the
 * staged file. A small file goes with its command, as ever.
 */
import { invokeMobileCommand, type MobileClient } from './transport'

/** The largest file that goes with its command. */
export const FILE_WHOLE_BYTES = 768 * 1024
/**
 * One piece while somebody looks: handing it over holds the page for 2 ms on a tablet, 10 at most
 * (768 KB: 11 to 18). Both are multiples of 3, so that no piece but the last ends in padding.
 */
export const FILE_PIECE_BYTES = 255 * 1024
/** One piece while the app is behind others: every call takes long there, and nobody waits to draw. */
export const FILE_HIDDEN_PIECE_BYTES = FILE_WHOLE_BYTES

/** The size of the next piece. */
export const filePieceBytes = (): number =>
  typeof document !== 'undefined' && document.visibilityState === 'hidden'
    ? FILE_HIDDEN_PIECE_BYTES
    : FILE_PIECE_BYTES

/** A file that lies in the app's cache folder in full: `id` names it, `bytes` is its length. */
export interface StagedFile {
  readonly id: string
  readonly bytes: number
}

/** What a command is given for the contents of a file: the bytes, or where they lie. */
export type FileContentArgs =
  | { readonly bytesBase64: string; readonly parts?: undefined }
  | { readonly parts: StagedFile; readonly bytesBase64?: undefined }

/** The contents were not wanted any more before they were all sent; nothing is left of them. */
export class FileContentDropped extends Error {
  constructor() {
    super('the file is not wanted any more')
    this.name = 'FileContentDropped'
  }
}

const SLICE = 0x2000 * 3

/** Base64 of these bytes, by the web view itself where it can. */
export function encodeBase64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64
  if (typeof native === 'function') return native.call(bytes)
  let out = ''
  for (let i = 0; i < bytes.length; i += SLICE) {
    out += btoa(String.fromCharCode(...bytes.subarray(i, i + SLICE)))
  }
  return out
}

export interface FileContentOptions {
  /** Asked before each piece: false ends it with `FileContentDropped`. */
  readonly wanted?: () => boolean
}

/**
 * Hands `bytes` to `use` in the form its command takes. A staged file is there until `use` is done,
 * so a second command can take it when the first is refused, and is deleted then in any case.
 */
export async function withFileContent<T>(
  client: Pick<MobileClient, 'transport'>,
  bytes: Uint8Array,
  use: (content: FileContentArgs) => Promise<T>,
  { wanted = () => true }: FileContentOptions = {},
): Promise<T> {
  if (bytes.byteLength <= FILE_WHOLE_BYTES) return use({ bytesBase64: encodeBase64(bytes) })
  const { transport } = client
  if (!wanted()) throw new FileContentDropped()
  const { id } = await invokeMobileCommand<{ id: string }>(transport, 'mobile_parts_begin')
  try {
    for (let offset = 0; offset < bytes.byteLength;) {
      if (!wanted()) throw new FileContentDropped()
      const piece = bytes.subarray(offset, offset + filePieceBytes())
      await invokeMobileCommand(transport, 'mobile_parts_append', {
        id,
        offset,
        chunkBase64: encodeBase64(piece),
      })
      offset += piece.byteLength
    }
    if (!wanted()) throw new FileContentDropped()
    return await use({ parts: { id, bytes: bytes.byteLength } })
  } finally {
    // one that was moved to its place is gone already; what stays goes when the app starts again
    void invokeMobileCommand(transport, 'mobile_parts_discard', { id }).catch(() => {})
  }
}
