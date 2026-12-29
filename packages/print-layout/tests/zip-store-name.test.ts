import { describe, expect, it } from 'vitest'
import { buildStoreZip } from '../src/zip-store'

describe('buildStoreZip entry names', () => {
  it('refuses a name longer than the 16-bit ZIP length field', () => {
    const name = `${'a'.repeat(65536)}.png`
    expect(() => buildStoreZip([{ name, data: new Uint8Array([1]) }])).toThrow(/65535/)
  })

  it('still writes a name that fits the 16-bit length field', () => {
    const name = `${'a'.repeat(20)}.png`
    const zip = buildStoreZip([{ name, data: new Uint8Array([1]) }])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    expect(view.getUint16(26, true)).toBe(name.length)
  })
})
