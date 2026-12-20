/**
 * How a text file (Markdown, HTML, plain text, JSON …) is decoded when it is
 * read as material. Everything that judges such a file by its text, the reader
 * itself and the marks check, decodes it here so that they see the same words.
 */

const FATAL_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })
// windows-1252 maps every byte, so this fallback can never fail
const WINDOWS_1252_DECODER = new TextDecoder('windows-1252')

/**
 * Whether the bytes open with a UTF-32LE or UTF-32BE BOM. Neither
 * `decodeTextBytes` nor `decodeCsvBuffer` can decode UTF-32, and a
 * UTF-32LE BOM (`FF FE 00 00`) is also a valid UTF-16LE BOM followed by two
 * NUL bytes, so this must be checked before any UTF-16 handling runs.
 */
export function isUtf32BomDeclared(bytes: Uint8Array): boolean {
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff) return true // UTF-32BE
  if (bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) return true // UTF-32LE
  return false
}

/**
 * BOM-aware text decode; invalid UTF-8 falls back to windows-1252 so callers
 * index what survives. null only for a BOM-declared UTF-32 file.
 */
export function decodeTextBytes(input: Uint8Array): string | null {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  if (isUtf32BomDeclared(bytes)) return null
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes.toString('utf16le', 2)
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    // Node buffers have no 'utf-16be'; TextDecoder (full ICU, Node >= 14) does
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const payload = bom ? bytes.subarray(3) : bytes
  try {
    return FATAL_UTF8_DECODER.decode(payload)
  } catch {
    return WINDOWS_1252_DECODER.decode(payload)
  }
}
