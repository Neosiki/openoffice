import { describe, expect, it } from 'vitest'
import { buildStoreZip } from '../src/zip-store'

/** Entry count a reader gets from EOCD, or from ZIP64 when the classic field is saturated. */
function zipEntryCount(zip: Uint8Array): number {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const eocd = zip.length - 22
  expect(view.getUint32(eocd, true)).toBe(0x06054b50)
  const classic = view.getUint16(eocd + 10, true)
  if (classic !== 0xffff) return classic
  const locator = eocd - 20
  expect(view.getUint32(locator, true)).toBe(0x07064b50)
  const zip64At = Number(view.getBigUint64(locator + 8, true))
  expect(view.getUint32(zip64At, true)).toBe(0x06064b50)
  return Number(view.getBigUint64(zip64At + 32, true))
}

describe('buildStoreZip entry count', () => {
  it('records 65536 entries without wrapping the EOCD count to 0', () => {
    const n = 65536
    const zip = buildStoreZip(
      Array.from({ length: n }, (_, i) => ({
        name: `${i}.png`,
        data: new Uint8Array([1]),
      })),
    )
    expect(zipEntryCount(zip)).toBe(n)
  })
})
