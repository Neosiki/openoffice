/** The charset a page declares in a `<meta>`, with what stands before it. */
const DECLARATION = /(<meta\b[^>]*?\bcharset\s*=\s*["']?\s*)([\w.:-]+)/i
/** The declaration is ASCII and stands in the first kilobytes. */
const HEAD_BYTES = 4096

function decoded(bytes: Uint8Array, charset: string): string | null {
  try {
    return new TextDecoder(charset, { fatal: true }).decode(bytes)
  } catch {
    // not in this encoding, or a name no decoder has
    return null
  }
}

/**
 * The source of an opened page. The editor writes UTF-8, so a page that is not is
 * read in the encoding it is in, and its declaration is changed to the one it will
 * be saved with. Read as UTF-8 its letters would turn into replacement characters,
 * and the next save would write them over the file.
 */
export function pageSource(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return declaredUtf8(new TextDecoder('utf-16le').decode(bytes))
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return declaredUtf8(new TextDecoder('utf-16be').decode(bytes))
  }
  try {
    // the editor keeps a UTF-8 mark and writes it back
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, HEAD_BYTES))
    const charset = DECLARATION.exec(head)?.[2]
    const declared = charset ? decoded(bytes, charset) : null
    if (declared !== null) return declaredUtf8(declared)
    const korean = decoded(bytes, 'euc-kr')
    if (korean !== null && /[\uAC00-\uD7A3]/.test(korean)) return declaredUtf8(korean)
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  }
}

function declaredUtf8(source: string): string {
  return source.replace(DECLARATION, '$1utf-8')
}
