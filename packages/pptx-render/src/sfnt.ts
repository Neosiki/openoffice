/** The four letters of a table, script, language or feature as the number a font file has them as. */
export const tagOf = (letters: string): number =>
  [...letters].reduce((n, c) => (n << 8) | c.charCodeAt(0), 0) >>> 0

/** Where the tables of a face are in its font file. `face` = where its table directory is. */
export function sfntTables(file: DataView, face: number): Map<string, number> {
  const out = new Map<string, number>()
  for (let i = 0; i < file.getUint16(face + 4); i++) {
    const record = face + 12 + 16 * i
    const tag = [0, 1, 2, 3].map((k) => String.fromCharCode(file.getUint8(record + k))).join('')
    out.set(tag, file.getUint32(record + 8))
  }
  return out
}
