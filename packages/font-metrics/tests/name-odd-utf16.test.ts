import { mkdtempSync, openSync, closeSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildSfnt } from './helpers/synthetic-font'
import { readFaceNames } from '../src/sfnt'

/**
 * Name table with one well-formed Windows family name and one UTF-16 record
 * whose length is odd. Font files are untrusted; an odd length is not a
 * UTF-16 string, and swap16 throws on it.
 */
function nameTableWithOddUtf16(): Buffer {
  const family = Buffer.from('OddSafe', 'utf16le').swap16()
  const odd = Buffer.from([0x00, 0x41, 0x00]) // three bytes, not a UTF-16 run
  const records = [
    { platform: 3, encoding: 1, language: 0x0409, nameId: 1, bytes: family },
    { platform: 3, encoding: 1, language: 0x0409, nameId: 6, bytes: odd },
  ]
  const header = Buffer.alloc(6)
  header.writeUInt16BE(0, 0)
  header.writeUInt16BE(records.length, 2)
  const stringBase = 6 + 12 * records.length
  header.writeUInt16BE(stringBase, 4)
  const dir = Buffer.alloc(12 * records.length)
  let cursor = 0
  records.forEach((r, i) => {
    const at = 12 * i
    dir.writeUInt16BE(r.platform, at)
    dir.writeUInt16BE(r.encoding, at + 2)
    dir.writeUInt16BE(r.language, at + 4)
    dir.writeUInt16BE(r.nameId, at + 6)
    dir.writeUInt16BE(r.bytes.length, at + 8)
    dir.writeUInt16BE(cursor, at + 10)
    cursor += r.bytes.length
  })
  return Buffer.concat([header, dir, family, odd])
}

describe('name table UTF-16 bounds', () => {
  it('keeps a well-formed family name when another record has an odd UTF-16 length', () => {
    const dir = mkdtempSync(join(tmpdir(), 'font-metrics-odd-name-'))
    const path = join(dir, 'odd.ttf')
    writeFileSync(path, buildSfnt([['name', nameTableWithOddUtf16()]]))
    const fd = openSync(path, 'r')
    try {
      const names = readFaceNames(fd, 0)
      expect(names).not.toBeNull()
      expect(names!.families).toContain('OddSafe')
    } finally {
      closeSync(fd)
    }
  })
})
