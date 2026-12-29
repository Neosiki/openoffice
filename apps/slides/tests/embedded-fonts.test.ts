import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import * as opentype from 'opentype.js'
import type { RunStyle } from '@genoffice/pptx-render'

vi.mock('../src/main/shaped-metrics', () => ({
  initShapedMetrics: () => {},
  shapedMeasure: () => null,
  shapedFamily: () => null,
  gtMeasure: () => null,
  gtVersion: () => 0,
  complexScriptOf: () => null,
}))

/** The parts whose font was taken out */
const unpacked = vi.hoisted(() => [] as Uint8Array[])
vi.mock('@genoffice/pptx-engine', async (original) => {
  const engine = await original<typeof import('@genoffice/pptx-engine')>()
  return {
    ...engine,
    eotToSfnt: (part: Uint8Array) => (unpacked.push(part), engine.eotToSfnt(part)),
  }
})

import {
  createSystemFontMetrics,
  getPrivateFontData,
  listPrivateFontFaces,
  rejectPrivateFaces,
  resetFontRegistry,
  setUserFontDir,
  deckFontsFrom,
  type DeckFonts,
} from '../src/main/fonts'

const style = (fontFamily: string, over: Partial<RunStyle> = {}): RunStyle => ({
  fontFamily,
  fontSizePx: 100,
  bold: false,
  italic: false,
  ...over,
})

describe('document-embedded fonts', () => {
  it('a bold-only embed serves plain runs too (PowerPoint draws the only embedded face)', () => {
    const sfnt = new Uint8Array(
      readFileSync(join(__dirname, '../../docs/src/renderer/fonts/Caladea-Bold.ttf')),
    )
    const deck = deckFontsFrom([{ typeface: 'Zz Embed Bold Only', style: 'bold', part: sfnt }])
    const m = createSystemFontMetrics(deck)
    expect(m.displayFamily!(style('Zz Embed Bold Only'))).toMatch(/Caladea/)
    expect(m.measure('MMMM', style('Zz Embed Bold Only'))).toBe(
      m.measure('MMMM', style('Zz Embed Bold Only', { bold: true })),
    )
  })
})

describe('each deck keeps to the fonts it carries', () => {
  // Two decks embed the same family, each subsetted to its own text
  const deckWith = (family: string, adv: number): DeckFonts =>
    deckFontsFrom([
      { typeface: family, style: 'regular', part: weightedFont(family, 'Regular', 400, adv) },
    ])

  it('two open decks measure and draw with their own cut of a family', () => {
    const name = 'Ieum Probe Shared'
    const [a, b] = [deckWith(name, 600), deckWith(name, 800)]
    const [ma, mb] = [createSystemFontMetrics(a), createSystemFontMetrics(b)]
    // The one opened last does not take the name from the other
    expect(ma.measure('A', style(name))).toBe(60)
    expect(mb.measure('A', style(name))).toBe(80)
    expect(ma.measure('A', style(name))).toBe(60)
    ma.displayFamily!(style(name))
    mb.displayFamily!(style(name))
    const advance = (deck: DeckFonts) => {
      const font = opentype.parse(getPrivateFontData(`${name}|00`, deck)!)
      return font.glyphs.get(font.charToGlyphIndex('A')).advanceWidth
    }
    expect(advance(a)).toBe(600)
    expect(advance(b)).toBe(800)
    const src = (deck: DeckFonts) => listPrivateFontFaces(deck).find((f) => f.family === name)!.src
    expect(src(a)).not.toBe(src(b))
  })

  it('a deck without the font does not see the one another deck carries', () => {
    const name = 'Ieum Probe Private'
    const deck = deckWith(name, 600)
    const own = createSystemFontMetrics(deck)
    own.displayFamily!(style(name))
    expect(faceIds(name, deck)).toEqual([`${name}|00`])
    const other = createSystemFontMetrics()
    expect(other.measure('A', style(name))).toBe(other.measure('A', style('Ieum Probe Nowhere')))
    expect(faceIds(name)).toEqual([])
    expect(getPrivateFontData(`${name}|00`)).toBeNull()
  })

  it('a face the page could not load is left out of measuring and listing', () => {
    const name = 'Ieum Probe Refused'
    const deck = deckWith(name, 600)
    const before = createSystemFontMetrics(deck)
    before.displayFamily!(style(name))
    expect(before.measure('A', style(name))).toBe(60)
    const { src } = listPrivateFontFaces(deck).find((f) => f.family === name)!
    expect(rejectPrivateFaces([src!], deck)).toBe(true)
    // Telling it again changes nothing, so the layout is not due again
    expect(rejectPrivateFaces([src!], deck)).toBe(false)

    const after = createSystemFontMetrics(deck)
    after.displayFamily!(style(name))
    expect(after.measure('A', style(name))).toBe(after.measure('A', style('Ieum Probe Nowhere')))
    expect(faceIds(name, deck)).toEqual([])
    // Another deck's cut of the same family is another file, and still loads
    const twin = deckWith(name, 800)
    expect(createSystemFontMetrics(twin).measure('A', style(name))).toBe(80)
  })

  it("a rebuilt registry keeps the deck's own fonts", () => {
    const name = 'Ieum Probe Kept'
    const deck = deckWith(name, 600)
    expect(createSystemFontMetrics(deck).measure('A', style(name))).toBe(60)
    resetFontRegistry()
    expect(createSystemFontMetrics(deck).measure('A', style(name))).toBe(60)
  })
})

describe('an embedded face is taken out of its part', () => {
  /** What is measured with a deck of its own that has the family in `part` */
  const widthIn = (family: string, part: Uint8Array): number =>
    createSystemFontMetrics(deckFontsFrom([{ typeface: family, style: 'regular', part }])).measure(
      'A',
      style(family),
    )
  // A part not seen before, on this PC either
  const fresh = (family: string, adv: number): Uint8Array =>
    weightedFont(family, `Regular ${process.pid}-${Date.now()}`, 400, adv)

  it('when text asks for it, and not again while its file is there', () => {
    const name = 'Ieum Probe Once'
    const part = fresh(name, 600)
    unpacked.length = 0
    const other = deckFontsFrom([{ typeface: name, style: 'regular', part }])
    createSystemFontMetrics(other).measure('A', style('Ieum Probe Nowhere'))
    expect(unpacked).toEqual([])
    expect(widthIn(name, part)).toBe(60)
    expect(unpacked).toEqual([part])
    expect(widthIn(name, part)).toBe(60)
    expect(unpacked).toHaveLength(1)
  })

  it('unless its family is installed', () => {
    const name = 'Ieum Probe Installed'
    const store = mkdtempSync(join(tmpdir(), 'ieum-installed-'))
    try {
      writeFileSync(join(store, 'installed.ttf'), weightedFont(name, 'Regular', 400, 700))
      setUserFontDir(store)
      resetFontRegistry()
      unpacked.length = 0
      expect(widthIn(name, fresh(name, 600))).toBe(70)
      expect(unpacked).toEqual([])
    } finally {
      setUserFontDir('')
      resetFontRegistry()
      rmSync(store, { recursive: true, force: true })
    }
  })

  it('and where none is in it the family has a substitute', () => {
    const name = 'Ieum Probe Broken'
    const part = new Uint8Array(64).fill(process.pid & 0xff)
    unpacked.length = 0
    const m = createSystemFontMetrics(deckFontsFrom([{ typeface: name, style: 'regular', part }]))
    expect(m.measure('A', style(name))).toBe(m.measure('A', style('Ieum Probe Nowhere')))
    m.measure('A', style(name, { bold: true }))
    expect(unpacked).toEqual([part])
  })
})

/** A real sfnt whose own family name is `familyName` (name 1), at an OS/2 weight. */
function weightedFont(familyName: string, styleName: string, weightClass: number, adv: number) {
  const box = new opentype.Path()
  box.moveTo(100, 0)
  box.lineTo(100, 700)
  box.lineTo(adv - 100, 700)
  box.lineTo(adv - 100, 0)
  box.close()
  const font = new opentype.Font({
    familyName,
    styleName,
    // Typed as a string, but opentype.js writes it straight into OS/2 usWeightClass
    weightClass: weightClass as unknown as string,
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs: [
      new opentype.Glyph({
        name: '.notdef',
        unicode: 0,
        advanceWidth: 600,
        path: new opentype.Path(),
      }),
      new opentype.Glyph({
        name: 'space',
        unicode: 32,
        advanceWidth: 250,
        path: new opentype.Path(),
      }),
      new opentype.Glyph({ name: 'A', unicode: 65, advanceWidth: adv, path: box }),
    ],
  })
  return new Uint8Array(font.toArrayBuffer())
}

describe('"Family Bold" typefaces draw with the face they were measured with', () => {
  // A Bold file listed under its own GDI family ("나눔스퀘어 Bold") whose name records carry
  // the base family: Chromium resolves neither spelling to that face (its weight-suffix
  // lookup skips " bold"), so the face must reach the canvas as a FontFace under the
  // requested name — and must not take the base family's slot from the sibling Regular.
  it('an embedded Bold face registers under the requested name, beside its Regular sibling', () => {
    const deck = deckFontsFrom([
      {
        typeface: 'Ieum Probe Square',
        style: 'regular',
        part: weightedFont('Ieum Probe Square', 'Regular', 400, 600),
      },
      {
        typeface: 'Ieum Probe Square Bold',
        style: 'bold',
        part: weightedFont('Ieum Probe Square', 'Bold', 700, 700),
      },
    ])
    const m = createSystemFontMetrics(deck)
    // Regular first, so a later Bold-face registration that lands on its slot shows
    expect(m.displayFamily!(style('Ieum Probe Square'))).toBe('Ieum Probe Square')
    for (const over of [{}, { bold: true }, { italic: true }, { bold: true, italic: true }])
      expect(m.displayFamily!(style('Ieum Probe Square Bold', over))).toBe('Ieum Probe Square Bold')
    expect(m.measure('A', style('Ieum Probe Square Bold'))).toBe(70)
    expect(m.measure('A', style('Ieum Probe Square'))).toBe(60)
    expect(weightOf('Ieum Probe Square|00', deck)).toBe(400)
    expect(weightOf('Ieum Probe Square Bold|00', deck)).toBe(700)
    expect(weightOf('Ieum Probe Square Bold|10', deck)).toBe(700)
    // The upright face serves the italic runs undeclared, so Chromium slants it
    expect(faceIds('Ieum Probe Square Bold', deck)).toEqual([
      'Ieum Probe Square Bold|00',
      'Ieum Probe Square Bold|10',
    ])
  })

  it('a "Bold" name landing on a Regular-weight face keeps the face its own name', () => {
    const deck = deckFontsFrom([
      {
        typeface: 'Ieum Probe Plain Bold',
        style: 'regular',
        part: weightedFont('Ieum Probe Plain', 'Regular', 400, 600),
      },
    ])
    const m = createSystemFontMetrics(deck)
    expect(m.displayFamily!(style('Ieum Probe Plain Bold'))).toBe('Ieum Probe Plain')
  })

  const nanumBold = 'C:\\Windows\\Fonts\\NanumSquareB.ttf'
  it.runIf(process.platform === 'win32' && existsSync(nanumBold))(
    'installed 나눔스퀘어 Bold is served to the canvas (Windows with NanumSquare installed)',
    () => {
      const m = createSystemFontMetrics()
      for (const over of [{}, { bold: true }, { italic: true }])
        expect(m.displayFamily!(style('나눔스퀘어 Bold', over))).toBe('나눔스퀘어 Bold')
      expect(weightOf('나눔스퀘어 Bold|00')).toBe(700)
      expect(weightOf('나눔스퀘어 Bold|10')).toBe(700)
      // No italic face exists: declaring the upright one italic would draw it unslanted
      expect(faceIds('나눔스퀘어 Bold')).toEqual(['나눔스퀘어 Bold|00', '나눔스퀘어 Bold|10'])
    },
  )
})

/** OS/2 weight of the bytes served for a registered private face. */
function weightOf(id: string, deck?: DeckFonts): number {
  expect(faceIds(id.split('|')[0]!, deck)).toContain(id)
  return opentype.parse(getPrivateFontData(id, deck)!).tables.os2.usWeightClass
}

function faceIds(family: string, deck?: DeckFonts): string[] {
  return listPrivateFontFaces(deck)
    .filter((f) => f.family === family)
    .map((f) => f.id)
    .sort()
}

describe('alias families split by weight across files', () => {
  const office = existsSync('/Applications/Microsoft PowerPoint.app/Contents/Resources/DFonts')
  it.runIf(process.platform === 'darwin' && office)(
    'Yu Gothic UI bold resolves to the Bold collection, registering a distinct bold face',
    () => {
      const m = createSystemFontMetrics()
      m.displayFamily!(style('Yu Gothic UI'))
      m.displayFamily!(style('Yu Gothic UI', { bold: true }))
      const ids = listPrivateFontFaces().map((f) => f.id)
      expect(ids).toContain('Yu Gothic UI|00')
      expect(ids).toContain('Yu Gothic UI|10')
    },
  )
})
