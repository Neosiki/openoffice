import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import * as opentype from 'opentype.js'
import type { RunStyle } from '@genoffice/pptx-render'

/** What the page answers: every letter 0.6em wide, whatever it is */
const page = vi.hoisted(() => ({
  asked: [] as Array<{ text: string; bold: boolean }>,
}))
vi.mock('../src/main/shaped-metrics', () => ({
  initShapedMetrics: () => {},
  shapedMeasure: () => null,
  shapedFamily: () => null,
  gtMeasure: (text: string, _family: string, size: number, bold: boolean) => {
    page.asked.push({ text, bold })
    return [...text].length * 0.6 * size
  },
  gtVersion: () => 0,
  complexScriptOf: () => null,
}))

import {
  createSystemFontMetrics,
  getPrivateFontData,
  resetFontRegistry,
  setUserFontDir,
  deckFontsFrom,
} from '../src/main/fonts'

const style = (fontFamily: string, over: Partial<RunStyle> = {}): RunStyle => ({
  fontFamily,
  fontSizePx: 100,
  bold: false,
  italic: false,
  ...over,
})

/** A font with CFF outlines, which is what opentype.js writes: `letters` → their advances */
function font(familyName: string, letters: Record<string, number>): Uint8Array {
  const box = new opentype.Path()
  box.moveTo(50, 0)
  box.lineTo(50, 500)
  box.lineTo(200, 500)
  box.close()
  const glyph = (name: string, unicode: number, advanceWidth: number) =>
    new opentype.Glyph({
      name,
      unicode,
      advanceWidth,
      path: unicode > 32 ? box : new opentype.Path(),
    })
  return new Uint8Array(
    new opentype.Font({
      familyName,
      styleName: 'Regular',
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      glyphs: [
        glyph('.notdef', 0, 500),
        ...Object.entries(letters).map(([c, w]) =>
          glyph(`g${c.codePointAt(0)}`, c.codePointAt(0)!, w),
        ),
      ],
    }).toArrayBuffer(),
  )
}

const deckOf = (...fonts: Array<[string, Record<string, number>]>) =>
  deckFontsFrom(
    fonts.map(([typeface, letters]) => ({
      typeface,
      style: 'regular' as const,
      part: font(typeface, letters),
    })),
  )

describe('widths of a font the deck carries', () => {
  it('takes letters from the page that draws them, and spaces from the file', () => {
    const m = createSystemFontMetrics(deckOf(['Ieum Space Probe', { ' ': 225, A: 550 }]))
    expect(m.measure('A', style('Ieum Space Probe'))).toBeCloseTo(60, 6)
    expect(m.measure(' ', style('Ieum Space Probe'))).toBeCloseTo(22.5, 6)
    expect(m.measure('  ', style('Ieum Space Probe'))).toBeCloseTo(45, 6)
  })

  it('finds the signs of a symbol font by the letters they are typed with', () => {
    const store = mkdtempSync(join(tmpdir(), 'slides-letter-widths-'))
    try {
      // An installed one is measured by its file: the letters are at U+F000 and up there
      writeFileSync(
        join(store, 'signs.ttf'),
        font('Ieum Signs', { '\uf020': 300, '\uf041': 890, '\uf0fc': 910 }),
      )
      setUserFontDir(store)
      resetFontRegistry()
      const m = createSystemFontMetrics()
      expect(m.covers!('A', style('Ieum Signs'))).toBe(true)
      expect(m.covers!('ü', style('Ieum Signs'))).toBe(true)
      expect(m.covers!('B', style('Ieum Signs'))).toBe(false)
      expect(m.measure(' ', style('Ieum Signs'))).toBeCloseTo(30, 6)
    } finally {
      setUserFontDir('')
      resetFontRegistry()
      rmSync(store, { recursive: true, force: true })
    }
  })

  it('makes bold of it by the step of its outlines, from the letters as they are', () => {
    const m = createSystemFontMetrics(deckOf(['Ieum Bold Probe', { ' ': 225, A: 550, B: 550 }]))
    const bold = style('Ieum Bold Probe', { bold: true })
    page.asked.length = 0
    // CFF: 27 thousandths more a letter
    expect(m.measure('AB', bold)).toBeCloseTo(120 + 2 * 2.7, 6)
    expect(m.measure(' ', bold)).toBeCloseTo(22.5 + 2.7, 6)
    expect(page.asked).toEqual([{ text: 'AB', bold: false }])
    expect(m.thickens!(bold)).toBe(true)
    expect(m.thickens!(style('Ieum Bold Probe'))).toBe(false)
  })
})

describe('characters a font lacks', () => {
  // Fonts the deck carries take the places of those a PC may not have
  const deck = deckOf(
    ['Ieum Lack Probe', { ' ': 225, A: 550, '1': 550 }],
    ['Cambria Math', { '∙': 247, A: 700 }],
    ['Segoe UI Emoji', { '1': 550, '\u{1f600}': 1373, '\u{1f468}': 1373 }],
  )
  const m = createSystemFontMetrics(deck)
  const own = style('Ieum Lack Probe')

  it('come from the one PowerPoint takes them from', () => {
    expect(m.standIn!('∙', own)).toBe('Cambria Math')
    expect(m.standIn!('A', own)).toBeUndefined()
    // Nobody here has it
    expect(m.standIn!('\ue123', own)).toBeUndefined()
    const lent = { ...own, standIn: 'Cambria Math' }
    expect(m.measure('∙', lent)).toBe(m.measure('∙', style('Cambria Math')))
    expect(m.covers!('∙', own)).toBe(false)
    expect(m.covers!('∙', lent)).toBe(true)
    // The line is still that of the run's own font
    expect(m.metrics(lent)).toEqual(m.metrics(own))
    expect(m.displayFamily!(lent)).toBe(m.displayFamily!(own))
  })

  it('are asked of the page where several make up one picture', () => {
    expect(m.standIn!('1\ufe0f\u20e3', own)).toBe('Segoe UI Emoji')
    expect(m.standIn!('1', own)).toBeUndefined()
    page.asked.length = 0
    m.measure('\u{1f468}\u200d\u{1f469}', { ...own, standIn: 'Segoe UI Emoji' })
    expect(page.asked.map((a) => a.text)).toEqual(['\u{1f468}\u200d\u{1f469}'])
  })
})

describe('the copy of a font the page gets', () => {
  it('has a name in its outlines that Chromium accepts', () => {
    const name = 'Ieum Name Probe'
    const sfnt = font(name, { A: 550 })
    // The outlines are named by letters: Korean fonts have Korean ones there
    const inCff = Buffer.from(sfnt).indexOf('IeumNameProbeRegular', tableAt(sfnt, 'CFF '), 'latin1')
    expect(inCff).toBeGreaterThan(0)
    sfnt.set([0xc7, 0xd1, 0x28, 0x20], inCff)
    const deck = deckFontsFrom([{ typeface: name, style: 'regular', part: sfnt }])
    createSystemFontMetrics(deck).displayFamily!(style(name))
    const copy = Buffer.from(getPrivateFontData(`${name}|00`, deck)!)
    expect(copy.toString('latin1', inCff, inCff + 20)).toBe('----NameProbeRegular')
    // nothing else is touched
    copy.set(sfnt.subarray(inCff, inCff + 4), inCff)
    expect(copy.equals(Buffer.from(sfnt))).toBe(true)
  })

  it('has no empty tables', () => {
    const name = 'Ieum Empty Table Probe'
    // Left behind by the tool the font was made with
    const sfnt = withTable(font(name, { A: 550 }), 'TSI3', new Uint8Array())
    const deck = deckFontsFrom([{ typeface: name, style: 'regular', part: sfnt }])
    createSystemFontMetrics(deck).displayFamily!(style(name))
    const copy = new Uint8Array(getPrivateFontData(`${name}|00`, deck)!)
    expect(() => tableAt(copy, 'TSI3')).toThrow()
    expect(opentype.parse(copy.buffer).charToGlyphIndex('A')).toBe(1)
  })

  it('has kerning pairs as long as they say', () => {
    const name = 'Ieum Pair Probe'
    // One pair, A and B 50 closer, in a table that says it goes on for 65512 bytes
    const pairs = [0, 1, 0, 65512, 1, 1, 6, 0, 0, 1, 2, 0x10000 - 50]
    const kern = new Uint8Array(pairs.flatMap((n) => [n >> 8, n & 0xff]))
    const sfnt = withTable(font(name, { A: 550, B: 550 }), 'kern', kern)
    const deck = deckFontsFrom([{ typeface: name, style: 'regular', part: sfnt }])
    const m = createSystemFontMetrics(deck)
    expect(m.kernPair!('A', 'B', style(name))).toBeCloseTo(-5, 6)
    const copy = new Uint8Array(getPrivateFontData(`${name}|00`, deck)!)
    const at = tableAt(copy, 'kern')
    expect(new DataView(copy.buffer).getUint16(at + 6)).toBe(kern.length - 4)
    // The pairs are untouched
    expect([...copy.subarray(at + 8)]).toEqual([...kern.subarray(8)])
  })

  it('has a character map without a language, and without glyphs the font does not have', () => {
    const name = 'Ieum Map Probe'
    const sfnt = font(name, { A: 550, B: 550 })
    const v = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength)
    const cmap = tableAt(sfnt, 'cmap')
    const map = cmap + v.getUint32(cmap + 8)
    expect(v.getUint16(map)).toBe(4)
    const segments = v.getUint16(map + 6)
    // As fonts of Hanyang have it: the end of the map stands for glyph 65535
    const lastDelta = map + 16 + 2 * segments + segments - 2
    expect(v.getUint16(lastDelta)).toBe(1)
    v.setUint16(lastDelta, 0)
    // As some of the fonts of Office have it
    v.setUint16(map + 4, 1)
    const deck = deckFontsFrom([{ typeface: name, style: 'regular', part: sfnt }])
    createSystemFontMetrics(deck).displayFamily!(style(name))
    const copy = new DataView(getPrivateFontData(`${name}|00`, deck)!)
    expect(copy.getUint16(map + 4)).toBe(0)
    expect(copy.getUint16(lastDelta)).toBe(1)
    // The letters keep their glyphs
    const parsed = opentype.parse(copy.buffer as ArrayBuffer)
    expect([...'AB'].map((c) => parsed.charToGlyphIndex(c))).toEqual([1, 2])
  })
})

/** The font with one more table */
function withTable(sfnt: Uint8Array, tag: string, table: Uint8Array): Uint8Array {
  const n = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength).getUint16(4)
  const directory = 12 + 16 * n
  const out = new Uint8Array(sfnt.length + 16 + table.length)
  out.set(sfnt.subarray(0, directory))
  out.set(sfnt.subarray(directory), directory + 16)
  out.set(table, sfnt.length + 16)
  const v = new DataView(out.buffer)
  v.setUint16(4, n + 1)
  for (let i = 0; i < n; i++) v.setUint32(20 + 16 * i, v.getUint32(20 + 16 * i) + 16)
  out.set(
    [...tag].map((c) => c.charCodeAt(0)),
    directory,
  )
  v.setUint32(directory + 8, sfnt.length + 16)
  v.setUint32(directory + 12, table.length)
  return out
}

/** Where a table of a font starts */
function tableAt(sfnt: Uint8Array, tag: string): number {
  const v = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength)
  for (let i = 0; i < v.getUint16(4); i++)
    if (String.fromCharCode(...sfnt.subarray(12 + 16 * i, 16 + 16 * i)) === tag)
      return v.getUint32(12 + 16 * i + 8)
  throw new Error(`no ${tag}`)
}
