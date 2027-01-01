/**
 * FreeMind and Freeplane maps (`.mm`) read into a new, unsaved map: the
 * structure, notes, links, folding and sides come over; what the file holds
 * besides is left behind; a file that is not such a map opens nothing. The
 * map saves as an `.xmind` that opens like any other.
 */
import { describe, expect, it } from 'vitest'
import { parseFreeMind } from '../src/renderer/document/freemind'

const XML =
  '\ufeff<?xml version="1.0" encoding="UTF-16"?><map version="1.0.1"><node TEXT="회의 정리"/></map>'

function utf16(text: string, littleEndian: boolean): Uint8Array {
  const out = new DataView(new ArrayBuffer(text.length * 2))
  for (let i = 0; i < text.length; i++) out.setUint16(i * 2, text.charCodeAt(i), littleEndian)
  return new Uint8Array(out.buffer)
}

describe('a FreeMind map in UTF-16', () => {
  it('opens in either byte order', () => {
    for (const littleEndian of [true, false]) {
      const read = parseFreeMind(utf16(XML, littleEndian))
      expect(read.ok && read.root.text).toBe('회의 정리')
    }
  })

  it('is not text when a unit is cut in half', () => {
    const read = parseFreeMind(utf16(XML, true).subarray(0, -1))
    expect(read.ok).toBe(false)
  })
})
