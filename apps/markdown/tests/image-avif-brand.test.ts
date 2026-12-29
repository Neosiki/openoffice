import { expect, it } from 'vitest'
import { sniffExportImageMime, remoteExportImageMime } from '../src/shared/export-image-mime'
const bytes = (brand: string) =>
  new Uint8Array([0, 0, 0, 20, ...Array.from('ftyp' + brand, (c) => c.charCodeAt(0))])
it.each(['avi', 'aviX'])('does not claim incomplete or unrelated %s signatures', (brand) => {
  expect(sniffExportImageMime(bytes(brand))).toBeNull()
  expect(remoteExportImageMime(bytes(brand), 'image/png', 'pic')).toBe('image/png')
})
it.each(['avif', 'avis'])('recognizes %s', (brand) =>
  expect(sniffExportImageMime(bytes(brand))).toBe('image/avif'),
)
