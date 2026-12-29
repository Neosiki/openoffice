import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { copyTables, readTables } from '../src/main/face-reader'
import { outlineReader } from '../src/main/glyph-outlines'

const ui = resolve(dirname(fileURLToPath(import.meta.url)), '../../../packages/ui')
const CARLITO = resolve(ui, 'src/fonts/Carlito-Regular.ttf')
const NOTO_SERIF = resolve(ui, 'template-fonts/NotoSerifKR-Regular.otf')

const tags = (file: DataView): string[] =>
  Array.from({ length: file.getUint16(4) }, (_, i) =>
    String.fromCharCode(...[0, 1, 2, 3].map((n) => file.getUint8(12 + 16 * i + n))),
  )

describe('outlines of single glyphs', () => {
  it.each([
    ['TrueType', CARLITO],
    ['CFF', NOTO_SERIF],
  ])('%s', (_kind, path) => {
    const outline = outlineReader(path, 0)
    const h = outline('H')!
    expect(h.d).toMatch(/^M[\d-]/)
    expect(h.advance).toBeGreaterThan(400)
    // on a baseline at 0, at 1000 units an em: a capital stands on it, a comma goes below
    expect(h.top).toBeGreaterThan(600)
    expect(Math.abs(h.bottom)).toBeLessThan(20)
    expect(outline(',')!.bottom).toBeGreaterThan(50)
    expect(outline(' ')).toMatchObject({ d: '', top: 0, bottom: 0 })
    expect(outline('\u{1F600}')).toBeNull()
  })
})

describe('a font file of some of its tables', () => {
  it('leaves the rest out, or keeps their names', () => {
    const all = tags(readTables(CARLITO, 0, []))
    expect(all).toContain('GPOS')
    expect(tags(new DataView(copyTables(CARLITO, 0, ['head', 'cmap'])))).toEqual(['cmap', 'head'])
    expect(readTables(CARLITO, 0, ['head']).byteLength).toBe(12 + 16 * all.length + 54)
  })
})
