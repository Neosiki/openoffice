/**
 * Families whose file names do not spell them resolve through the installed files' own name
 * tables (Times New Roman → times.ttf, A2Z 1 → 에이투지체-1Thin.otf), including the OS's
 * style-word-stripped spellings (a face declared "Paperlogy 1 Thin" is enumerated as
 * "Paperlogy 1", "Eras Bold ITC" as "Eras ITC"); a family no file declares still falls to
 * the substitute chain.
 */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as opentype from 'opentype.js'

const store = mkdtempSync(join(tmpdir(), 'slides-font-family-'))

vi.mock('../src/main/shaped-metrics', () => ({
  initShapedMetrics: () => {},
  shapedMeasure: () => null,
  shapedFamily: () => null,
  gtMeasure: () => null,
  gtVersion: () => 0,
  complexScriptOf: () => null,
}))

import {
  createSystemFontMetrics,
  displayFamilyFor,
  familyAvailable,
  fvarInstanceNames,
  instanceFamilyKeys,
  listPrivateFontFaces,
  resetFontRegistry,
  setUserFontDir,
} from '../src/main/fonts'

/** A real sfnt under a chosen family name (same helper as font-install-local). `more` = its
 *  weight, the advance of its one letter, and the family its designer counts it to (name 16). */
function fontBytes(
  familyName: string,
  styleName = 'Regular',
  more: { weight?: number; advance?: number; typographic?: string } = {},
): Buffer {
  const box = new opentype.Path()
  box.moveTo(100, 0)
  box.lineTo(100, 700)
  box.lineTo(500, 700)
  box.lineTo(500, 0)
  box.close()
  const font = new opentype.Font({
    familyName,
    styleName,
    ...(more.weight ? { weightClass: more.weight as unknown as string } : {}),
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
        name: 'A',
        unicode: 65,
        advanceWidth: more.advance ?? 600,
        path: box,
      }),
    ],
  })
  if (more.typographic) {
    const names = (font as unknown as { names: Record<string, Record<string, unknown>> }).names
    for (const platform of Object.values(names)) platform.preferredFamily = { en: more.typographic }
  }
  return Buffer.from(font.toArrayBuffer())
}

beforeAll(() => {
  // File names that spell nothing like the families they carry (like a download folder or a
  // Korean font file name does).
  writeFileSync(join(store, 'font (3).ttf'), fontBytes('Ieum Probe Family'))
  writeFileSync(join(store, 'mystery-file.ttf'), fontBytes('Ieum Probe Paperlogy 1 Thin'))
  writeFileSync(join(store, 'another-file.ttf'), fontBytes('Ieum Probe Eras Bold ITC'))
  // One design in two files, as Korean fonts come: Windows lists the bold as a family of its own.
  // The second pair is one family of two styles.
  const design = 'Ieum Probe Square'
  writeFileSync(
    join(store, 'IeumProbeSquareR.ttf'),
    fontBytes(design, 'Regular', { advance: 500, typographic: design }),
  )
  writeFileSync(
    join(store, 'IeumProbeSquareB.ttf'),
    fontBytes(`${design} Bold`, 'Regular', { weight: 700, advance: 700, typographic: design }),
  )
  writeFileSync(join(store, 'IeumProbePair.ttf'), fontBytes('Ieum Probe Pair', 'Regular'))
  writeFileSync(
    join(store, 'IeumProbePairB.ttf'),
    fontBytes('Ieum Probe Pair', 'Bold', { weight: 700, advance: 700 }),
  )
  // the same in files that do not say so, the regular one first (malgun.ttf, malgunbd.ttf)
  writeFileSync(join(store, 'first.ttf'), fontBytes('Ieum Probe Duo', 'Regular'))
  writeFileSync(
    join(store, 'second.ttf'),
    fontBytes('Ieum Probe Duo', 'Bold', { weight: 700, advance: 700 }),
  )
  // One file for weights 400 to 900, each a font by its own name to Office
  copyFileSync(
    resolve(__dirname, '../../../packages/ui/template-fonts/PlayfairDisplay[wght].ttf'),
    join(store, 'variable.ttf'),
  )
  setUserFontDir(store)
  resetFontRegistry()
})

afterAll(() => {
  setUserFontDir('')
  resetFontRegistry()
  rmSync(store, { recursive: true, force: true })
})

describe('resolving installed families by their declared names', () => {
  it('finds a file whose name spells nothing like the family', () => {
    expect(familyAvailable('Ieum Probe Family')).toBe(true)
  })

  it('answers the OS style-word-stripped spelling of a face family', () => {
    // A trailing weight word is dropped by the OS's family enumeration
    expect(familyAvailable('Ieum Probe Paperlogy 1')).toBe(true)
    // …and the declared spelling itself still resolves
    expect(familyAvailable('Ieum Probe Paperlogy 1 Thin')).toBe(true)
    // The same for a style word inside the name ("Eras Bold ITC" → "Eras ITC")
    expect(familyAvailable('Ieum Probe Eras ITC')).toBe(true)
  })

  it('leaves a family no file declares to the substitute chain', () => {
    expect(familyAvailable('Ieum Probe Nowhere')).toBe(false)
  })
})

describe('the bold of a family', () => {
  const measure = (fontFamily: string, bold: boolean) =>
    createSystemFontMetrics().measure('A', { fontFamily, fontSizePx: 100, bold, italic: false })

  it.skipIf(process.platform === 'darwin')(
    'is made where Windows lists the bold as another',
    () => {
      expect(measure('Ieum Probe Square', false)).toBeCloseTo(50, 6)
      // The regular, stepped as PowerPoint steps outlines it makes bold (CFF: 27 thousandths)
      expect(measure('Ieum Probe Square', true)).toBeCloseTo(52.7, 6)
      // The other family is bold as it is
      expect(measure('Ieum Probe Square Bold', false)).toBeCloseTo(70, 6)
      expect(measure('Ieum Probe Square Bold', true)).toBeCloseTo(70, 6)
    },
  )

  it('is the bold file of the same family', () => {
    expect(measure('Ieum Probe Pair', false)).toBeCloseTo(60, 6)
    expect(measure('Ieum Probe Pair', true)).toBeCloseTo(70, 6)
  })

  it.each(['Ieum Probe Pair', 'Ieum Probe Duo'])('is what its bold italic leans: %s', (family) => {
    const metrics = createSystemFontMetrics()
    const style = { fontFamily: family, fontSizePx: 100, bold: true, italic: true }
    expect(metrics.measure('A', style)).toBeCloseTo(70, 6)
    expect(metrics.textOutline!('A', style)).toMatchObject({ advance: 700, slant: true })
    expect(metrics.textOutline!('A', style)).not.toHaveProperty('thicken')
    const plain = { ...style, italic: false }
    expect(metrics.textOutline!('A', plain)).not.toHaveProperty('slant')
    // a family without a bold is made bold, and without an italic made to lean
    const made = { ...style, fontFamily: 'Ieum Probe Family' }
    expect(metrics.textOutline!('A', made)).toMatchObject({ slant: true, thicken: true })
    expect(metrics.textOutline!('힣', { ...made, fontFamily: 'Ieum Probe Nowhere' })?.d).not.toBe(
      '',
    )
  })

  // PowerPoint for Windows: Pretendard has a bold, and yet "Pretendard Bold" is its regular
  it.skipIf(process.platform !== 'win32')('is not asked for by a name in a CFF family', () => {
    expect(measure('Ieum Probe Pair Bold', false)).toBeCloseTo(60, 6)
    expect(measure('Ieum Probe Pair Bold', true)).toBeCloseTo(70, 6)
    expect(measure('Ieum Probe Pair-Whatever', false)).toBeCloseTo(60, 6)
    expect(familyAvailable('Ieum Probe Pair Light')).toBe(false)
  })
})

describe('a weight of a variable font by its name', () => {
  const width = (fontFamily: string, bold = false) =>
    createSystemFontMetrics().measure('Hamburg', {
      fontFamily,
      fontSizePx: 100,
      bold,
      italic: false,
    })

  it('is measured where it stands on the axis, and is not another font', () => {
    expect(familyAvailable('Playfair Display Black')).toBe(true)
    // a weight the file lacks: the plain one stands in for it, except on Windows
    expect(familyAvailable('Playfair Display Thin')).toBe(process.platform !== 'win32')
    const widths = ['', ' Medium', ' ExtraBold', ' Black'].map((w) => width(`Playfair Display${w}`))
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
    expect(new Set(widths).size).toBe(4)
    // its bold is made out of it
    expect(width('Playfair Display Medium', true)).toBeCloseTo(widths[1]!, 6)
  })

  it('tells the page which weight of the file to draw', () => {
    width('Playfair Display Medium')
    const face = listPrivateFontFaces().find((f) => f.family === 'Playfair Display Medium')
    expect(face).toMatchObject({ weight: '500', bold: false })
    expect(face).not.toHaveProperty('stretch')
  })
})

describe('variable-font named instances', () => {
  /** A minimal fvar table: one 20-byte axis and `names` instances of 8 bytes each. */
  function fvarTable(names: Array<string | undefined>): Buffer {
    const header = 16
    const axisSize = 20
    const instanceSize = 8
    const buf = Buffer.alloc(header + axisSize + names.length * instanceSize)
    buf.writeUInt16BE(1, 0) // majorVersion
    buf.writeUInt16BE(16, 4) // axesArrayOffset
    buf.writeUInt16BE(1, 8) // axisCount
    buf.writeUInt16BE(axisSize, 10)
    buf.writeUInt16BE(names.length, 12)
    buf.writeUInt16BE(instanceSize, 14)
    const base = header + axisSize
    names.forEach((_, i) => buf.writeUInt16BE(300 + i, base + i * instanceSize))
    return buf
  }

  it('reads the instance subfamily names of an fvar table', () => {
    const names = fvarTable(['Banner', 'Regular Display', undefined])
    expect(
      fvarInstanceNames(names, (id) =>
        id === 300 ? 'Banner' : id === 301 ? 'Regular Display' : undefined,
      ),
    ).toEqual(['Banner', 'Regular Display'])
  })

  it('turns an instance name into the family the OS enumerates', () => {
    // "Sitka" + "Banner Semibold" → the OS family "Sitka Banner"
    expect(instanceFamilyKeys('Sitka', 'Banner Semibold')).toContain('sitkabanner')
    // "Segoe UI Variable" + "Regular Display" → "Segoe UI Variable Display"
    expect(instanceFamilyKeys('Segoe UI Variable', 'Regular Display')).toContain(
      'segoeuivariabledisplay',
    )
    // A bare weight instance adds no family of its own
    expect(instanceFamilyKeys('Sitka', 'Regular')).toEqual([])
  })
})

describe('drawing family of a hit', () => {
  it('keeps the requested spelling when the face family only adds OS-dropped style words', () => {
    // RAGE.TTF declares "Rage Italic" but the OS enumerates "Rage"; CSS resolves "Rage" only
    expect(displayFamilyFor('Rage', 'Rage Italic')).toBe('Rage')
    expect(displayFamilyFor('Paperlogy 4', 'Paperlogy 4 Regular')).toBe('Paperlogy 4')
  })

  it('keeps the face family of an alias or same-name hit', () => {
    // Calibri resolves through the bundled Carlito face, served under its own name
    expect(displayFamilyFor('Calibri', 'Carlito')).toBe('Carlito')
    expect(displayFamilyFor('Times New Roman', 'Times New Roman')).toBe('Times New Roman')
  })
})
