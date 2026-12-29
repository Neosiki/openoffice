/**
 * Writes the invisible text of a page picture (textLayer.ts) into a PDF.
 *
 * The text is drawn with text render mode 3, which paints nothing, in a font
 * of its own: each code stands for one character at one width, and the font's
 * map says which character that is. Any script goes in without a font file that
 * has its letters, and one font serves the document. The widths are the page's
 * own, because readers take a gap or an overlap between letters for a space.
 *
 * The font's glyphs are plain boxes, not empty outlines. PDFium measures a
 * piece of text by its glyphs' outlines and drops one that is zero wide when
 * it reads a page's text: with empty glyphs every character that stood alone
 * (a digit in a table cell) was missing from search and copy.
 */
import { PDFName, PDFString, type PDFDocument, type PDFPage, type PDFRef } from 'pdf-lib'
import type { TextLine } from './textLayer'

const PX_TO_PT = 0.75
const FONT_NAME = 'IeumTextLayer'
const UNITS_PER_EM = 1000
const ASCENT = 880
const DESCENT = -120

/** Widths are told apart in steps of this many units, up to two em. */
const WIDTH_STEP = 25
const WIDTH_STEPS = (2 * UNITS_PER_EM) / WIDTH_STEP

/** A TrueType font whose glyph `n` is a box `n` width steps wide (glyph 0 one em). */
export function boxFontBytes(): Uint8Array {
  const widths = Array.from({ length: WIDTH_STEPS + 1 }, (_, step) =>
    step === 0 ? UNITS_PER_EM : step * WIDTH_STEP,
  )
  const table = (size: number, fill: (view: DataView) => void) => {
    const bytes = new Uint8Array(size)
    fill(new DataView(bytes.buffer))
    return bytes
  }
  const GLYPH_BYTES = 36
  const glyf = table(GLYPH_BYTES * widths.length, (view) => {
    widths.forEach((width, index) => {
      const at = index * GLYPH_BYTES
      // one contour, bounding box, last point 3, no instructions, four on-curve points
      const shorts = [1, 0, DESCENT, width, ASCENT, 3, 0]
      shorts.forEach((value, place) => view.setInt16(at + place * 2, value))
      for (let point = 0; point < 4; point += 1) view.setUint8(at + 14 + point, 1)
      const height = ASCENT - DESCENT
      const deltas = [0, 0, width, 0, DESCENT, height, 0, -height]
      deltas.forEach((value, place) => view.setInt16(at + 18 + place * 2, value))
    })
  })
  const loca = table((widths.length + 1) * 2, (view) => {
    for (let index = 0; index <= widths.length; index += 1)
      view.setUint16(index * 2, (index * GLYPH_BYTES) / 2)
  })
  const hmtx = table(widths.length * 4, (view) => {
    widths.forEach((width, index) => view.setUint16(index * 4, width))
  })
  const head = table(54, (view) => {
    view.setUint32(0, 0x00010000)
    view.setUint32(4, 0x00010000)
    view.setUint32(12, 0x5f0f3cf5)
    view.setUint16(16, 0x0003)
    view.setUint16(18, UNITS_PER_EM)
    view.setInt16(38, DESCENT)
    view.setInt16(40, 2 * UNITS_PER_EM)
    view.setInt16(42, ASCENT)
    view.setUint16(46, 8)
    view.setInt16(48, 2)
  })
  const hhea = table(36, (view) => {
    view.setUint32(0, 0x00010000)
    view.setInt16(4, ASCENT)
    view.setInt16(6, DESCENT)
    view.setUint16(10, 2 * UNITS_PER_EM)
    view.setInt16(16, 2 * UNITS_PER_EM)
    view.setInt16(18, 1)
    view.setUint16(34, widths.length)
  })
  const maxp = table(32, (view) => {
    view.setUint32(0, 0x00010000)
    view.setUint16(4, widths.length)
    view.setUint16(6, 4)
    view.setUint16(8, 1)
    view.setUint16(14, 1)
  })
  // Sorted by tag, as the format asks.
  const tables: [string, Uint8Array][] = [
    ['glyf', glyf],
    ['head', head],
    ['hhea', hhea],
    ['hmtx', hmtx],
    ['loca', loca],
    ['maxp', maxp],
  ]
  const padded = (size: number) => (size + 3) & ~3
  const directory = 12 + tables.length * 16
  const total = tables.reduce((sum, [, bytes]) => sum + padded(bytes.length), directory)
  const font = new Uint8Array(total)
  const view = new DataView(font.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(4, tables.length)
  view.setUint16(6, 64)
  view.setUint16(8, 2)
  view.setUint16(10, tables.length * 16 - 64)
  let at = directory
  let headAt = 0
  const sum = (from: number, size: number) => {
    let result = 0
    for (let index = from; index < from + size; index += 4)
      result = (result + view.getUint32(index)) >>> 0
    return result
  }
  tables.forEach(([tag, bytes], index) => {
    font.set(bytes, at)
    if (tag === 'head') headAt = at
    const entry = 12 + index * 16
    for (let char = 0; char < 4; char += 1) view.setUint8(entry + char, tag.charCodeAt(char))
    view.setUint32(entry + 4, sum(at, padded(bytes.length)))
    view.setUint32(entry + 8, at)
    view.setUint32(entry + 12, bytes.length)
    at += padded(bytes.length)
  })
  view.setUint32(headAt + 8, (0xb1b0afba - sum(0, total)) >>> 0)
  return font
}

const hex4 = (value: number) => value.toString(16).padStart(4, '0')

/** The layer font's codes: one for each character at each width the document uses. */
export class LayerCodes {
  private readonly codes = new Map<string, number>()
  private readonly entries: { readonly text: string; readonly step: number }[] = []

  /** The code of `text` at the width nearest to `advance` (thousandths), and that width. */
  of(text: string, advance: number): { readonly code: number; readonly width: number } {
    const step = Math.min(WIDTH_STEPS, Math.max(1, Math.round(advance / WIDTH_STEP)))
    const key = `${step}|${text}`
    let code = this.codes.get(key)
    if (code === undefined) {
      if (this.entries.length >= 0xffff) throw new Error('Too many characters for one PDF font.')
      this.entries.push({ text, step })
      code = this.entries.length
      this.codes.set(key, code)
    }
    return { code, width: step * WIDTH_STEP }
  }

  /** The glyph of each code, two bytes each (`CIDToGIDMap`). */
  glyphMap(): Uint8Array {
    const map = new Uint8Array((this.entries.length + 1) * 2)
    this.entries.forEach(({ step }, index) => {
      map[(index + 1) * 2 + 1] = step
    })
    return map
  }

  /** The width of each code from 1 on. */
  widths(): number[] {
    return this.entries.map(({ step }) => step * WIDTH_STEP)
  }

  /** The font's ToUnicode map. */
  toUnicode(): string {
    const lines = [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange',
    ]
    const chars = this.entries.map(({ text }, index) => {
      let units = ''
      for (let at = 0; at < text.length; at += 1) units += hex4(text.charCodeAt(at))
      return `<${hex4(index + 1)}> <${units}>`
    })
    // A block holds at most 100 entries.
    for (let at = 0; at < chars.length; at += 100) {
      const block = chars.slice(at, at + 100)
      lines.push(`${block.length} beginbfchar`, ...block, 'endbfchar')
    }
    lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end')
    return lines.join('\n')
  }
}

function fixed(value: number): string {
  const text = value.toFixed(2)
  return text.includes('.') ? text.replace(/\.?0+$/, '') || '0' : text
}

/** The content stream of one page's invisible text; `fontKey` names the layer font. */
export function textLayerContent(
  lines: readonly TextLine[],
  heightPt: number,
  fontKey: string,
  codes: LayerCodes,
): string {
  const parts = ['q BT 3 Tr']
  for (const line of lines) {
    const { ux, uy, size } = line
    // PDF pages count upwards; the direction turns with them.
    const matrix = [ux, -uy, uy, ux].map((part) => part.toFixed(5).replace(/\.?0+$/, ''))
    const place = `${fixed(line.x * PX_TO_PT)} ${fixed(heightPt - line.y * PX_TO_PT)}`
    let shown = ''
    /** Where the pen stands after what was shown, in thousandths of the size. */
    let pen = 0
    for (const char of line.chars) {
      const start = (char.at / size) * 1000
      const back = Math.round(pen - start)
      if (back !== 0) {
        shown += `${back} `
        pen -= back
      }
      const { code, width } = codes.of(char.text, (char.advance / size) * 1000)
      shown += `<${hex4(code)}>`
      pen += width
    }
    parts.push(
      `/${fontKey} ${fixed(size * PX_TO_PT)} Tf ${matrix.join(' ')} ${place} Tm [${shown}] TJ`,
    )
  }
  parts.push('ET Q')
  return parts.join('\n')
}

/** The parts of the font written last, when every character is known. */
interface LayerFont {
  readonly ref: PDFRef
  readonly toUnicode: PDFRef
  readonly glyphMap: PDFRef
  readonly widths: PDFRef
}

/** Adds invisible text to pages of one document; the font goes in with the first text. */
export class TextLayerWriter {
  private readonly codes = new LayerCodes()
  private font: LayerFont | null = null
  private readonly keys = new WeakMap<PDFPage, string>()

  constructor(private readonly pdf: PDFDocument) {}

  addTo(page: PDFPage, lines: readonly TextLine[]): void {
    if (lines.length === 0) return
    const { context } = this.pdf
    page.node.addContentStream(context.register(context.flateStream(this.contentFor(page, lines))))
  }

  /** The operators that write `lines` on `page`, to put among other content. */
  contentFor(page: PDFPage, lines: readonly TextLine[]): string {
    this.font ??= this.embedFont()
    let key = this.keys.get(page)
    if (key === undefined) {
      key = page.node.newFontDictionary(FONT_NAME, this.font.ref).asString().replace(/^\//, '')
      this.keys.set(page, key)
    }
    return textLayerContent(lines, page.getHeight(), key, this.codes)
  }

  /** Call once, after the last page: the character map needs every character used. */
  finish(): void {
    if (!this.font) return
    const { context } = this.pdf
    context.assign(this.font.toUnicode, context.flateStream(this.codes.toUnicode()))
    context.assign(this.font.glyphMap, context.flateStream(this.codes.glyphMap()))
    context.assign(this.font.widths, context.obj([1, this.codes.widths()]))
  }

  private embedFont(): LayerFont {
    const { context } = this.pdf
    const bytes = boxFontBytes()
    const file = context.register(context.flateStream(bytes, { Length1: bytes.length }))
    const descriptor = context.register(
      context.obj({
        Type: 'FontDescriptor',
        FontName: FONT_NAME,
        Flags: 4,
        FontBBox: [0, DESCENT, UNITS_PER_EM, ASCENT],
        ItalicAngle: 0,
        Ascent: ASCENT,
        Descent: DESCENT,
        CapHeight: 700,
        StemV: 80,
        FontFile2: file,
      }),
    )
    const glyphMap = context.nextRef()
    const widths = context.nextRef()
    const descendant = context.register(
      context.obj({
        Type: 'Font',
        Subtype: 'CIDFontType2',
        BaseFont: FONT_NAME,
        CIDSystemInfo: {
          Registry: PDFString.of('Adobe'),
          Ordering: PDFString.of('Identity'),
          Supplement: 0,
        },
        FontDescriptor: descriptor,
        DW: 1000,
        W: widths,
        CIDToGIDMap: glyphMap,
      }),
    )
    const toUnicode = context.nextRef()
    const ref = context.register(
      context.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: FONT_NAME,
        Encoding: PDFName.of('Identity-H'),
        DescendantFonts: [descendant],
        ToUnicode: toUnicode,
      }),
    )
    return { ref, toUnicode, glyphMap, widths }
  }
}
