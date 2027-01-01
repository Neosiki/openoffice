/**
 * The text of an opened file. The editor writes UTF-8, but a file can come from a
 * program that wrote UTF-16 or the Korean Windows encoding (CP949, which the
 * `euc-kr` decoder reads). Read as UTF-8 those turn into replacement characters,
 * and the next save would write them over the file.
 */
export function documentText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    // the editor keeps a UTF-8 mark and writes it back
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    const korean = koreanText(bytes)
    return korean ?? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  }
}

function koreanText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('euc-kr', { fatal: true }).decode(bytes)
    return /[\uAC00-\uD7A3]/.test(text) ? text : null
  } catch {
    return null
  }
}
