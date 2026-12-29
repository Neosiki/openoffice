/**
 * The invisible text over a page picture in a PDF, so the text of a page that
 * goes out as a picture can be searched, selected and copied.
 *
 * What goes in is decided by the picture, never by the document: the layer is
 * built from the characters the page's SVG draws, and each of them must also
 * leave ink in the picture (`visibleGlyphs`: the page is drawn again without
 * the characters and the two pictures are compared). A document holds text
 * nobody sees on the page: a form field's prompt, white letters, text under a
 * picture or outside its clip. Such text must not leave in a PDF whose pages
 * do not show it. When in doubt a character is left out.
 *
 * The engine's page text layout only tells where the spaces are (the SVG draws
 * none) and in which order the page reads; it never adds a character.
 */

/** 2x3 matrix `[a, b, c, d, e, f]` as in SVG: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = readonly [number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** `outer` after `inner`. */
function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer
  const [g, h, i, j, k, l] = inner
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ]
}

type Ink = readonly [number, number, number]

/** One drawn character of a page SVG. */
export interface SvgGlyph {
  readonly text: string
  /** The elements that draw it, as offsets in the SVG. */
  readonly spans: { readonly start: number; readonly end: number }[]
  /** From glyph space (px, origin on the baseline, y down) to page px. */
  readonly matrix: Matrix
  readonly size: number
  /** How far it reaches along its line, glyph space. */
  advance: number
  /** Its fill as RGB, null when the element does not say it plainly. */
  readonly ink: Ink | null
  spaceBefore: boolean
  spaceAfter: boolean
  /** Place of its run in the engine's reading order, once `markSpaces` found it. */
  order: number | null
}

interface Tag {
  readonly name: string
  readonly attrs: string
  readonly close: boolean
  readonly selfClosing: boolean
  readonly start: number
  readonly end: number
}

/** The tag at `at` (a `<`), scanned by hand: an image's href can hold megabytes. */
function readTag(svg: string, at: number): Tag | null {
  if (svg.startsWith('<!--', at)) {
    const end = svg.indexOf('-->', at + 4)
    return end < 0 ? null : skipped(at, end + 3)
  }
  if (svg.startsWith('<![CDATA[', at)) {
    const end = svg.indexOf(']]>', at + 9)
    return end < 0 ? null : skipped(at, end + 3)
  }
  let index = at + 1
  while (index < svg.length && svg[index] !== '>') {
    const char = svg[index]
    if (char === '"' || char === "'") {
      index = svg.indexOf(char, index + 1)
      if (index < 0) return null
    }
    index += 1
  }
  if (index >= svg.length) return null
  const close = svg[at + 1] === '/'
  const selfClosing = svg[index - 1] === '/'
  const from = at + (close ? 2 : 1)
  const name = /^[^\s/>]*/.exec(svg.slice(from, Math.min(index, from + 64)))?.[0] ?? ''
  const attrs = svg.slice(from + name.length, selfClosing ? index - 1 : index)
  return { name, attrs, close, selfClosing, start: at, end: index + 1 }
}

const skipped = (start: number, end: number): Tag => ({
  name: '',
  attrs: '',
  close: false,
  selfClosing: true,
  start,
  end,
})

const attrPatterns = new Map<string, RegExp>()

function attr(attrs: string, name: string): string | null {
  let pattern = attrPatterns.get(name)
  if (!pattern) {
    pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
    attrPatterns.set(name, pattern)
  }
  const match = pattern.exec(attrs)
  return match ? (match[1] ?? match[2] ?? '') : null
}

function numberOf(value: string | null, fallback: number): number {
  const parsed = value === null ? NaN : parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (whole, name: string) => {
    const lower = name.toLowerCase()
    const known = ENTITIES[lower]
    if (known !== undefined) return known
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : Number(lower.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

/** An SVG `transform` list; null when it holds something this module cannot place. */
export function parseTransform(value: string): Matrix | null {
  let matrix = IDENTITY
  let rest = value.trim()
  while (rest) {
    const match = /^(\w+)\s*\(([^)]*)\)[\s,]*/.exec(rest)
    if (!match) return null
    const n = (match[2] as string)
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    if (n.some((part) => !Number.isFinite(part))) return null
    const at = (index: number, fallback = 0) => n[index] ?? fallback
    let next: Matrix
    switch (match[1]) {
      case 'matrix':
        if (n.length !== 6) return null
        next = [at(0), at(1), at(2), at(3), at(4), at(5)]
        break
      case 'translate':
        next = [1, 0, 0, 1, at(0), at(1)]
        break
      case 'scale':
        next = [at(0, 1), 0, 0, at(1, at(0, 1)), 0, 0]
        break
      case 'rotate': {
        const angle = (at(0) * Math.PI) / 180
        const turn: Matrix = [
          Math.cos(angle),
          Math.sin(angle),
          -Math.sin(angle),
          Math.cos(angle),
          0,
          0,
        ]
        next = multiply(multiply([1, 0, 0, 1, at(1), at(2)], turn), [1, 0, 0, 1, -at(1), -at(2)])
        break
      }
      case 'skewX':
        next = [1, 0, Math.tan((at(0) * Math.PI) / 180), 1, 0, 0]
        break
      case 'skewY':
        next = [1, Math.tan((at(0) * Math.PI) / 180), 0, 1, 0, 0]
        break
      default:
        return null
    }
    matrix = multiply(matrix, next)
    rest = rest.slice(match[0].length)
  }
  return matrix
}

/** Where an `<svg>` element puts its content: its viewBox fitted into its box. */
function viewportMatrix(attrs: string, page: { width: number; height: number } | null): Matrix {
  const x = page ? 0 : numberOf(attr(attrs, 'x'), 0)
  const y = page ? 0 : numberOf(attr(attrs, 'y'), 0)
  const view = (attr(attrs, 'viewBox') ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
  const [left = 0, top = 0, viewWidth = 0, viewHeight = 0] = view
  const ownWidth = numberOf(attr(attrs, 'width'), viewWidth)
  const ownHeight = numberOf(attr(attrs, 'height'), viewHeight)
  const width = page?.width ?? ownWidth
  const height = page?.height ?? ownHeight
  if (view.length !== 4 || !(viewWidth > 0) || !(viewHeight > 0)) {
    // The page picture is the SVG stretched to the page box.
    return page && ownWidth > 0 && ownHeight > 0
      ? [width / ownWidth, 0, 0, height / ownHeight, 0, 0]
      : [1, 0, 0, 1, x, y]
  }
  let scaleX = width / viewWidth
  let scaleY = height / viewHeight
  let dx = 0
  let dy = 0
  if (attr(attrs, 'preserveAspectRatio') !== 'none') {
    const scale = Math.min(scaleX, scaleY)
    dx = (width - viewWidth * scale) / 2
    dy = (height - viewHeight * scale) / 2
    scaleX = scale
    scaleY = scale
  }
  return [scaleX, 0, 0, scaleY, x + dx - left * scaleX, y + dy - top * scaleY]
}

/** Containers whose content is not drawn where it stands. */
const NOT_DRAWN = new Set([
  'defs',
  'clipPath',
  'mask',
  'pattern',
  'symbol',
  'marker',
  'style',
  'title',
  'desc',
  'metadata',
])

/** The width to expect of a character while nothing on the page tells it, em. */
function nominalEm(text: string): number {
  const codePoint = text.codePointAt(0) ?? 0x20
  return codePoint < 0x80 || (codePoint >= 0xff61 && codePoint <= 0xffdc) ? 0.5 : 1
}

/** White space and characters that draw nothing (joiners, fillers, controls). */
const BLANK = /^[\s\p{Cc}\p{Cf}\u115f\u1160\u3164\uffa0]*$/u

/** User-perceived characters: an old-Hangul syllable or a joined emoji stays one. */
export function clusters(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(text)].map(
      (part) => part.segment,
    )
  }
  return [...text]
}

/** The fill an element gives its text: what it says itself, else what it inherits. */
function inkOf(attrs: string, inherited: Ink | null): Ink | null {
  if (attr(attrs, 'style') !== null || attr(attrs, 'class') !== null) return null
  const fill = attr(attrs, 'fill')
  if (fill === null) return inherited
  const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(fill.trim())?.[1]
  if (!digits) return null
  const wide = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits
  const channel = (at: number) => parseInt(wide.slice(at, at + 2), 16)
  return [channel(0), channel(2), channel(4)]
}

const BLACK: Ink = [0, 0, 0]

/**
 * The characters `svg` draws, in drawing order, placed on a page of
 * `width` x `height` px. White space is left out. An element this function
 * cannot place is left out too.
 */
export function readSvgGlyphs(svg: string, width: number, height: number): SvgGlyph[] {
  const glyphs: SvgGlyph[] = []
  interface Level {
    readonly name: string
    readonly matrix: Matrix | null
    readonly ink: Ink | null
  }
  const stack: Level[] = []
  let hiddenDepth = 0
  /** The circle drawn last, while nothing else followed it. */
  let circle: { start: number; end: number } | null = null
  let at = svg.indexOf('<')
  while (at >= 0) {
    const tag = readTag(svg, at)
    if (!tag) break
    const parent = stack[stack.length - 1]
    if (tag.close) {
      const left = stack.pop()
      if (left && NOT_DRAWN.has(left.name)) hiddenDepth -= 1
    } else if (tag.name && !tag.selfClosing) {
      const own = attr(tag.attrs, 'transform')
      const base: Matrix | null = parent ? parent.matrix : IDENTITY
      let matrix = base
      if (matrix && own !== null) {
        const parsed = parseTransform(own)
        matrix = parsed && multiply(matrix, parsed)
      }
      if (matrix && tag.name === 'svg') {
        matrix = multiply(matrix, viewportMatrix(tag.attrs, parent ? null : { width, height }))
      }
      const ink = inkOf(tag.attrs, parent ? parent.ink : BLACK)
      if (tag.name === 'text') {
        const end = svg.indexOf('</text>', tag.end)
        if (end < 0) break
        if (hiddenDepth === 0 && matrix) {
          pushText(
            glyphs,
            svg.slice(tag.end, end),
            tag.attrs,
            matrix,
            ink,
            { start: tag.start, end: end + '</text>'.length },
            circle,
          )
        }
        circle = null
        at = svg.indexOf('<', end + '</text>'.length)
        continue
      }
      if (NOT_DRAWN.has(tag.name)) hiddenDepth += 1
      stack.push({ name: tag.name, matrix, ink })
    }
    if (tag.name) circle = tag.name === 'circle' ? { start: tag.start, end: tag.end } : null
    at = svg.indexOf('<', tag.end)
  }
  const merged = mergeCopies(glyphs)
  measureAdvances(merged)
  return merged
}

/**
 * A character reaches to the next one on its line. The engine writes one element per
 * character without its width, and a middle dot may stand in the middle of a whole em.
 */
function measureAdvances(glyphs: readonly SvgGlyph[]): void {
  glyphs.forEach((glyph, index) => {
    const next = glyphs[index + 1]
    if (!next || next.size !== glyph.size) return
    const [a, b, c, d] = glyph.matrix
    if (Math.abs(next.matrix[0] - a) > 1e-3 || Math.abs(next.matrix[1] - b) > 1e-3) return
    if (Math.abs(next.matrix[2] - c) > 1e-3 || Math.abs(next.matrix[3] - d) > 1e-3) return
    const inverse = invert(glyph.matrix)
    if (!inverse) return
    const [along, across] = apply(inverse, next.matrix[4], next.matrix[5])
    if (Math.abs(across) > glyph.size * 0.1) return
    if (along > glyph.size * 0.1 && along <= glyph.size * 1.2) glyph.advance = along
  })
}

const MIDDLE_DOT = '\u00b7'

/** One `<text>` element's characters: a list of x places, or one run from the first. */
function pushText(
  glyphs: SvgGlyph[],
  content: string,
  attrs: string,
  matrix: Matrix,
  ink: Ink | null,
  span: { start: number; end: number },
  circle: { start: number; end: number } | null,
): void {
  const text = decodeXml(content.replace(/<[^>]*>/g, ''))
  // The engine draws a middle dot as a circle and puts the character on it unseen: the
  // circle is the ink it is judged by.
  const dot = text === MIDDLE_DOT && attr(attrs, 'fill-opacity') === '0' && circle !== null
  const spans = dot ? [circle, span] : [span]
  const parts = clusters(text)
  if (parts.length === 0) return
  const size = numberOf(attr(attrs, 'font-size'), 16)
  if (!(size > 0)) return
  const xs = (attr(attrs, 'x') ?? '0')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
  const y = numberOf(attr(attrs, 'y'), 0)
  if (xs.some((x) => !Number.isFinite(x))) return
  const nominal = parts.map((part) => nominalEm(part) * size)
  const total = nominal.reduce((sum, part) => sum + part, 0)
  const fitted = numberOf(attr(attrs, 'textLength'), 0)
  const stretch = fitted > 0 && total > 0 ? fitted / total : 1
  const anchor = attr(attrs, 'text-anchor')
  const shift =
    anchor === 'middle' ? (-total * stretch) / 2 : anchor === 'end' ? -total * stretch : 0
  let pen = (xs[0] ?? 0) + shift
  parts.forEach((part, index) => {
    const listed = xs.length > 1 ? xs[index] : undefined
    if (listed !== undefined) pen = listed
    const advance = (nominal[index] as number) * stretch
    if (!BLANK.test(part)) {
      glyphs.push({
        text: part,
        spans: [...spans],
        matrix: multiply(matrix, [1, 0, 0, 1, pen, y]),
        size,
        advance,
        ink,
        spaceBefore: false,
        spaceAfter: false,
        order: null,
      })
    }
    pen += advance
  })
}

/** Cells of a coarse grid over the page, to look only at the glyphs near one. */
class GlyphGrid {
  private readonly cells = new Map<string, number[]>()
  constructor(private readonly cell = 48) {}

  add(index: number, x: number, y: number): void {
    const key = `${Math.floor(x / this.cell)}|${Math.floor(y / this.cell)}`
    const list = this.cells.get(key)
    if (list) list.push(index)
    else this.cells.set(key, [index])
  }

  /** Glyphs added so far whose place is within `reach` px. */
  near(x: number, y: number, reach: number): number[] {
    const found: number[] = []
    const from = (value: number) => Math.floor((value - reach) / this.cell)
    const to = (value: number) => Math.floor((value + reach) / this.cell)
    for (let column = from(x); column <= to(x); column += 1) {
      for (let row = from(y); row <= to(y); row += 1) {
        const list = this.cells.get(`${column}|${row}`)
        if (list) found.push(...list)
      }
    }
    return found
  }
}

/** The longer side of a glyph on the page, px. */
function extentOf(glyph: SvgGlyph): number {
  const [a, b, c, d] = glyph.matrix
  return Math.max(glyph.advance * Math.hypot(a, b), glyph.size * Math.hypot(c, d))
}

/** A shadow or an outline draws a character twice at one place: one character of the text. */
function mergeCopies(glyphs: readonly SvgGlyph[]): SvgGlyph[] {
  const kept: SvgGlyph[] = []
  const grid = new GlyphGrid()
  for (const glyph of glyphs) {
    const [, , , , x, y] = glyph.matrix
    const reach = extentOf(glyph) * 0.15
    const twin = grid.near(x, y, reach).find((index) => {
      const other = kept[index] as SvgGlyph
      return (
        other.text === glyph.text &&
        Math.abs(other.matrix[4] - x) <= reach &&
        Math.abs(other.matrix[5] - y) <= reach
      )
    })
    if (twin !== undefined) {
      ;(kept[twin] as SvgGlyph).spans.push(...glyph.spans)
      continue
    }
    grid.add(kept.length, x, y)
    kept.push(glyph)
  }
  return kept
}

/** The glyph's em box in glyph space: ascent and descent of any bundled face fit in. */
const BOX_TOP = -0.95
const BOX_BOTTOM = 0.3

interface GlyphBox {
  readonly glyph: SvgGlyph
  /** Page px to glyph space, null for a degenerate matrix. */
  readonly inverse: Matrix | null
}

function invert(matrix: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = matrix
  const det = a * d - b * c
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** How far past its own box a glyph is looked for, em. */
interface Reach {
  readonly along: number
  readonly across: number
}
const OWN_BOX: Reach = { along: 0, across: 0 }
/** A stand-in font can draw a quotation mark or a bracket beside the slot it was given. */
const WIDE_BOX: Reach = { along: 0.7, across: 0.1 }
/** Letters side by side touch: only a real overlap counts. Lines do not. */
const CORE_BOX: Reach = { along: -0.1, across: 0 }
const TOUCHING: Reach = { along: 0.15, across: 0.15 }

/** Whether a page point is in the glyph's box, grown by `reach`. */
function holds(box: GlyphBox, x: number, y: number, reach: Reach): boolean {
  if (!box.inverse) return false
  const [a, b, c, d, e, f] = box.inverse
  const { size, advance } = box.glyph
  const localX = a * x + c * y + e
  const localY = b * x + d * y + f
  const along = reach.along * size
  const across = reach.across * size
  return (
    localX >= -along &&
    localX <= advance + along &&
    localY >= BOX_TOP * size - across &&
    localY <= BOX_BOTTOM * size + across
  )
}

function apply(matrix: Matrix, x: number, y: number): [number, number] {
  const [a, b, c, d, e, f] = matrix
  return [a * x + c * y + e, b * x + d * y + f]
}

/**
 * How glyphs that are taken out together must stand apart:
 * - `loose`: letters may touch, but none may stand in the box of one on another line (a whole
 *   page at once);
 * - `apart`: none may touch;
 * - `wide`: none may reach another's wide box.
 */
type Spacing = 'loose' | 'apart' | 'wide'

/** Whether the ink of one glyph could be taken for the other's. */
function conflicts(one: GlyphBox, other: GlyphBox, spacing: Spacing): boolean {
  const near = spacing === 'loose'
  // The probes of a glyph stand for its own ink, which the wide box lets reach out too.
  const steps = near ? [0.15, 0.5, 0.85] : spacing === 'wide' ? [-0.7, 0, 0.5, 1, 1.7] : [0, 0.5, 1]
  const reach = near ? CORE_BOX : spacing === 'wide' ? WIDE_BOX : TOUCHING
  const inside = (box: GlyphBox, probe: GlyphBox) => {
    const { glyph } = probe
    for (const u of steps) {
      for (const v of [0, 0.5, 1]) {
        const along =
          u < 0 ? u * glyph.size : u > 1 ? glyph.advance + 0.7 * glyph.size : u * glyph.advance
        const [x, y] = apply(
          glyph.matrix,
          along,
          (BOX_TOP + v * (BOX_BOTTOM - BOX_TOP)) * glyph.size,
        )
        if (holds(box, x, y, reach)) return true
      }
    }
    return false
  }
  return inside(one, other) || inside(other, one)
}

/** More groups than this on one page: the rest is left out of the text. */
const MAX_GROUPS = 12

/**
 * Splits glyphs into groups whose members cannot be mistaken for each other:
 * drawing the page without one group changes a member's box only by that
 * member's own ink. An ordinary page is a single group.
 */
export function separateGlyphs(
  glyphs: readonly SvgGlyph[],
  spacing: Spacing = 'loose',
): readonly (readonly SvgGlyph[])[] {
  const boxes = glyphs.map((glyph): GlyphBox => ({ glyph, inverse: invert(glyph.matrix) }))
  // Characters of one element come and go together, so they are one unit here.
  const groupOfSpan = new Map<number, number>()
  const groupOf: number[] = []
  const groups: SvgGlyph[][] = []
  const grid = new GlyphGrid()
  let widest = 0
  for (const glyph of glyphs) widest = Math.max(widest, extentOf(glyph))
  boxes.forEach((box, index) => {
    const { glyph } = box
    if (!box.inverse) return
    const [, , , , x, y] = glyph.matrix
    const shared = glyph.spans[0] && groupOfSpan.get(glyph.spans[0].start)
    const taken = new Set<number>()
    for (const other of grid.near(x, y, (extentOf(glyph) + widest) * 2.5)) {
      const used = groupOf[other]
      if (used === undefined || taken.has(used)) continue
      const near = boxes[other] as GlyphBox
      if (near.glyph.spans[0]?.start === glyph.spans[0]?.start) continue
      if (conflicts(near, box, spacing)) taken.add(used)
    }
    let group = shared ?? 0
    if (shared === undefined) while (taken.has(group)) group += 1
    // Neither a group of its own nor one where it could be told apart: left out.
    if (group >= MAX_GROUPS || taken.has(group)) return
    groupOf[index] = group
    for (const span of glyph.spans) groupOfSpan.set(span.start, group)
    grid.add(index, x, y)
    const members = groups[group]
    if (members) members.push(glyph)
    else groups[group] = [glyph]
  })
  return groups
}

/** The page SVG with the elements of `glyphs` taken out and everything else as it was. */
export function svgWithout(svg: string, glyphs: readonly SvgGlyph[]): string {
  const spans = glyphs.flatMap((glyph) => glyph.spans).sort((one, other) => one.start - other.start)
  const parts: string[] = []
  let at = 0
  for (const span of spans) {
    if (span.start < at) continue
    parts.push(svg.slice(at, span.start))
    at = span.end
  }
  parts.push(svg.slice(at))
  return parts.join('')
}

/** Reads rows `[top, top + height)` of a picture as RGBA. */
export interface PagePixels {
  readonly width: number
  readonly height: number
  rows(top: number, height: number): Uint8ClampedArray
}

/** A color channel must move this much for a person to have seen something there. */
const INK_THRESHOLD = 12
/** Rows compared at a time, so the comparison never holds a second whole page. */
const BAND_ROWS = 256

/**
 * The glyphs that can be seen: the page without them (`without`) differs from
 * the page (`page`) inside their box, grown by `reach`; with `byInk`, in their own color. `scale` is picture px per page px.
 */
export function visibleGlyphs(
  glyphs: readonly SvgGlyph[],
  page: PagePixels,
  without: PagePixels,
  scale: { readonly x: number; readonly y: number },
  reach: Reach = OWN_BOX,
  byInk = false,
): Set<SvgGlyph> {
  const seen = new Set<SvgGlyph>()
  const targets = glyphs.flatMap((glyph) => {
    const inverse = invert(glyph.matrix)
    if (!inverse) return []
    const left = -reach.along * glyph.size
    const right = glyph.advance + reach.along * glyph.size
    const top = (BOX_TOP - reach.across) * glyph.size
    const bottom = (BOX_BOTTOM + reach.across) * glyph.size
    const corners = [
      apply(glyph.matrix, left, top),
      apply(glyph.matrix, right, top),
      apply(glyph.matrix, left, bottom),
      apply(glyph.matrix, right, bottom),
    ]
    const xs = corners.map(([x]) => x * scale.x)
    const ys = corners.map(([, y]) => y * scale.y)
    return [
      {
        glyph,
        box: { glyph, inverse },
        left: Math.max(0, Math.floor(Math.min(...xs))),
        right: Math.min(page.width, Math.ceil(Math.max(...xs))),
        top: Math.max(0, Math.floor(Math.min(...ys))),
        bottom: Math.min(page.height, Math.ceil(Math.max(...ys))),
      },
    ]
  })
  for (let top = 0; top < page.height; top += BAND_ROWS) {
    const bottom = Math.min(page.height, top + BAND_ROWS)
    const here = targets.filter(
      (target) => target.top < bottom && target.bottom > top && !seen.has(target.glyph),
    )
    if (here.length === 0) continue
    const one = page.rows(top, bottom - top)
    const other = without.rows(top, bottom - top)
    for (const target of here) {
      const differs = (x: number, y: number): boolean => {
        const at = ((y - top) * page.width + x) * 4
        const drawn = byInk ? isInk(one, other, at, target.glyph.ink) : moved(one, other, at)
        return drawn && holds(target.box, (x + 0.5) / scale.x, (y + 0.5) / scale.y, reach)
      }
      if (
        anyPixel(
          target.left,
          target.right,
          Math.max(top, target.top),
          Math.min(bottom, target.bottom),
          differs,
        )
      )
        seen.add(target.glyph)
    }
  }
  return seen
}

/** Whether the pixel at `at` is not the same in the two pictures. */
function moved(page: Uint8ClampedArray, without: Uint8ClampedArray, at: number): boolean {
  for (let channel = at; channel < at + 3; channel += 1) {
    const change = Math.abs((page[channel] as number) - (without[channel] as number))
    if (change >= INK_THRESHOLD) return true
  }
  return false
}

/** How far off the way from the paper's color to the ink's a pixel of that ink may be. */
const INK_DRIFT = 40

/**
 * Whether the pixel moved from what lies under the text towards `ink`: a black
 * letter that reaches into a white one's box does not make the white one seen.
 */
function isInk(
  page: Uint8ClampedArray,
  without: Uint8ClampedArray,
  at: number,
  ink: Ink | null,
): boolean {
  if (!ink || !moved(page, without, at)) return false
  let along = 0
  let whole = 0
  for (let channel = 0; channel < 3; channel += 1) {
    const under = without[at + channel] as number
    along += ((page[at + channel] as number) - under) * ((ink[channel] as number) - under)
    whole += ((ink[channel] as number) - under) ** 2
  }
  if (whole === 0 || along <= 0) return false
  const share = Math.min(1, along / whole)
  for (let channel = 0; channel < 3; channel += 1) {
    const under = without[at + channel] as number
    const expected = under + share * ((ink[channel] as number) - under)
    if (Math.abs((page[at + channel] as number) - expected) > INK_DRIFT) return false
  }
  return true
}

function anyPixel(
  left: number,
  right: number,
  top: number,
  bottom: number,
  test: (x: number, y: number) => boolean,
): boolean {
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) if (test(x, y)) return true
  }
  return false
}

/**
 * The glyphs of a page a person can see. `drawWithout(svg)` draws the page SVG
 * it is given at the size of `page` and hands back its pixels.
 */
export async function findVisibleGlyphs(
  svg: string,
  all: readonly SvgGlyph[],
  page: PagePixels,
  scale: { readonly x: number; readonly y: number },
  drawWithout: (svg: string) => Promise<PagePixels>,
): Promise<SvgGlyph[]> {
  return visibleOf(svg, all.filter(canBeRead), page, scale, drawWithout)
}

/** Text smaller than this is a speck to a person, however black, px on the page (about 2 pt). */
const SMALLEST_PX = 2.7

const canBeRead = ({ size, matrix: [, , c, d] }: SvgGlyph) => size * Math.hypot(c, d) >= SMALLEST_PX

async function visibleOf(
  svg: string,
  glyphs: readonly SvgGlyph[],
  page: PagePixels,
  scale: { readonly x: number; readonly y: number },
  drawWithout: (svg: string) => Promise<PagePixels>,
): Promise<SvgGlyph[]> {
  const pass = async (candidates: readonly SvgGlyph[], spacing: Spacing) => {
    const seen = new Set<SvgGlyph>()
    const reach = spacing === 'wide' ? WIDE_BOX : OWN_BOX
    for (const group of separateGlyphs(candidates, spacing)) {
      const without = await drawWithout(svgWithout(svg, group))
      const found = visibleGlyphs(group, page, without, scale, reach, spacing === 'loose')
      for (const glyph of found) seen.add(glyph)
    }
    return seen
  }
  if (glyphs.length === 0) return []
  const seen = await pass(glyphs, 'loose')
  // Perhaps drawn beside its slot, or not in its own color (an emoji). Taken out one by one,
  // whatever changes nearby is its own.
  const late =
    seen.size < glyphs.length
      ? await pass(
          glyphs.filter((glyph) => !seen.has(glyph)),
          'wide',
        )
      : new Set<SvgGlyph>()
  if (seen.size + late.size < glyphs.length) {
    // Something here is hidden. A letter beside a hidden one may have reached into the box of
    // another hidden one, so the letters next to them are tested again, no two neighbors at once.
    // One found hidden by that casts the same doubt on its own neighbors.
    const others = glyphs.filter((glyph) => !late.has(glyph))
    const sure = new Set<SvgGlyph>()
    for (;;) {
      const doubtful = besideHidden(others, seen).filter((glyph) => !sure.has(glyph))
      if (doubtful.length === 0) break
      const found = await pass(doubtful, 'apart')
      for (const glyph of doubtful) {
        if (found.has(glyph)) sure.add(glyph)
        else seen.delete(glyph)
      }
    }
  }
  return glyphs.filter((glyph) => seen.has(glyph) || late.has(glyph))
}

/** The seen glyphs within two em of one that is not. */
function besideHidden(glyphs: readonly SvgGlyph[], seen: ReadonlySet<SvgGlyph>): SvgGlyph[] {
  const hidden = glyphs.filter((glyph) => !seen.has(glyph))
  const grid = new GlyphGrid()
  let widest = 0
  hidden.forEach((glyph, index) => {
    grid.add(index, glyph.matrix[4], glyph.matrix[5])
    widest = Math.max(widest, extentOf(glyph))
  })
  return glyphs.filter((glyph) => {
    if (!seen.has(glyph)) return false
    const [, , , , x, y] = glyph.matrix
    const reach = Math.max(extentOf(glyph), widest) * 2
    return grid.near(x, y, reach).some((index) => {
      const other = (hidden[index] as SvgGlyph).matrix
      return Math.abs(other[4] - x) <= reach && Math.abs(other[5] - y) <= reach
    })
  })
}

/** On a text element of an SVG made here (domSvg.ts): a space stands before it. */
export const SPACED = 'data-s'
/** On the same: the place of its text in the document, which is not always painted in order. */
export const READ_AT = 'data-n'

/** Marks the spaces and the reading order an SVG made here says itself. */
export function markFromSvg(svg: string, glyphs: readonly SvgGlyph[]): void {
  for (const glyph of glyphs) {
    const start = glyph.spans[0]?.start ?? 0
    const tag = svg.slice(start, svg.indexOf('>', start))
    glyph.spaceBefore = tag.includes(` ${SPACED}=`)
    const place = new RegExp(` ${READ_AT}="(\\d+)"`).exec(tag)?.[1]
    if (place !== undefined) glyph.order = Number(place)
  }
}

/**
 * Marks where the document has spaces and in which order it reads, from the engine's page text layout
 * (`getPageTextLayout`). Runs are found among the drawn characters by their
 * text; a run that is not drawn finds nothing and changes nothing.
 */
export function markSpaces(glyphs: readonly SvgGlyph[], layout: unknown): void {
  const runs = layoutRuns(layout)
  const used = new Uint8Array(glyphs.length)
  let cursor = 0
  let last: SvgGlyph | undefined
  for (const [order, run] of runs.entries()) {
    const wanted = run.text.replace(/\s+/gu, '')
    if (wanted === '') {
      if (run.text !== '' && last) last.spaceAfter = true
      continue
    }
    const at =
      findRun(glyphs, used, wanted, cursor, (glyph) => standsAt(glyph, run)) ??
      // A turned box has places of its own; one letter alone could be any other.
      (wanted.length > 1 ? findRun(glyphs, used, wanted, cursor, () => true) : null)
    if (!at) {
      last = undefined
      continue
    }
    // Walk the run's text and its glyphs together.
    let index = at.start
    let left = ''
    let space = false
    for (const char of run.text) {
      if (/\s/u.test(char)) {
        space = true
        continue
      }
      if (left === '') {
        const glyph = glyphs[index] as SvgGlyph
        if (space) glyph.spaceBefore = true
        glyph.order = order
        used[index] = 1
        last = glyph
        left = glyph.text
        index += 1
      }
      space = false
      left = left.slice(char.length)
    }
    if (space && last) last.spaceAfter = true
    cursor = at.end
  }
}

/**
 * Glyphs in the order the document reads: the SVG draws a page's tables after its
 * paragraphs. A character the layout does not name (a note's number) stays behind
 * the one drawn before it.
 */
export function inReadingOrder(glyphs: readonly SvgGlyph[]): SvgGlyph[] {
  let last = -1
  return glyphs
    .map((glyph) => {
      last = glyph.order ?? last
      return { glyph, order: last }
    })
    .sort((one, other) => one.order - other.order)
    .map(({ glyph }) => glyph)
}

interface LayoutRun {
  readonly text: string
  /** Where the run's first visible character stands, page px; top of the line for y. */
  readonly x: number
  readonly y: number
  readonly size: number
}

function standsAt(glyph: SvgGlyph, run: LayoutRun): boolean {
  const [, , , , x, y] = glyph.matrix
  return Math.abs(x - run.x) <= 3 && y >= run.y - 3 && y <= run.y + run.size * 2 + 3
}

function layoutRuns(layout: unknown): LayoutRun[] {
  try {
    const parsed: unknown = typeof layout === 'string' ? JSON.parse(layout) : layout
    const runs = (parsed as { runs?: unknown } | null)?.runs
    if (!Array.isArray(runs)) return []
    return runs.flatMap((run: Record<string, unknown> | null) => {
      const text = run?.displayText ?? run?.text
      if (!run || typeof text !== 'string') return []
      const number = (value: unknown) => (typeof value === 'number' ? value : 0)
      const offsets = Array.isArray(run.charX) ? run.charX : []
      const lead = Math.max(
        0,
        [...text].findIndex((char) => /\S/u.test(char)),
      )
      return [
        {
          text,
          x: number(run.x) + number(offsets[lead]),
          y: number(run.y),
          size: number(run.fontSize),
        },
      ]
    })
  } catch {
    return []
  }
}

function findRun(
  glyphs: readonly SvgGlyph[],
  used: Uint8Array,
  wanted: string,
  cursor: number,
  startsAt: (glyph: SvgGlyph) => boolean,
): { start: number; end: number } | null {
  const matchAt = (start: number): number => {
    let length = 0
    let index = start
    while (length < wanted.length) {
      const glyph = glyphs[index]
      if (!glyph || used[index] || !wanted.startsWith(glyph.text, length)) return -1
      length += glyph.text.length
      index += 1
    }
    return index
  }
  for (let step = 0; step < glyphs.length; step += 1) {
    const start = (cursor + step) % glyphs.length
    if (!startsAt(glyphs[start] as SvgGlyph)) continue
    const end = matchAt(start)
    if (end >= 0) return { start, end }
  }
  return null
}

/** A character of the layer: where it starts along its line and how far it reaches, px. */
interface Placed {
  readonly text: string
  readonly at: number
  readonly advance: number
}

/** Text written in one go: one direction, one size, one baseline. */
export interface TextLine {
  /** Baseline start on the page, px, y down. */
  readonly x: number
  readonly y: number
  /** Unit vector of the writing direction, y down. */
  readonly ux: number
  readonly uy: number
  readonly size: number
  readonly chars: Placed[]
}

/** The ascent the layer font declares (textLayerFont.ts). */
const ASCENT = 0.88

/** Glyphs in drawing order as lines, with the document's spaces. */
export function linesOf(glyphs: readonly SvgGlyph[]): TextLine[] {
  interface Mark {
    readonly glyph: SvgGlyph
    readonly x: number
    readonly y: number
    readonly ux: number
    readonly uy: number
    readonly size: number
    readonly advance: number
  }
  const marks = glyphs.map((glyph): Mark => {
    const [a, b, c, d, e, f] = glyph.matrix
    const along = Math.hypot(a, b) || 1
    return {
      glyph,
      x: e,
      y: f,
      ux: a / along,
      uy: b / along,
      size: glyph.size * (Math.hypot(c, d) || 1),
      advance: glyph.advance * along,
    }
  })
  const lines: TextLine[] = []
  let index = 0
  while (index < marks.length) {
    const first = marks[index] as Mark
    const sameLook = (mark: Mark) =>
      Math.abs(mark.ux - first.ux) < 0.01 &&
      Math.abs(mark.uy - first.uy) < 0.01 &&
      Math.abs(mark.size - first.size) < first.size * 0.03
    const offset = (mark: Mark) => {
      const dx = mark.x - first.x
      const dy = mark.y - first.y
      return { along: dx * first.ux + dy * first.uy, across: dy * first.ux - dx * first.uy }
    }
    /** Members after the first, as long as `next` accepts them. */
    const collect = (next: (mark: Mark, before: Mark) => boolean): Mark[] => {
      const members = [first]
      for (let at = index + 1; at < marks.length; at += 1) {
        const mark = marks[at] as Mark
        if (!sameLook(mark) || !next(mark, members[members.length - 1] as Mark)) break
        members.push(mark)
      }
      return members
    }
    const across = collect((mark, before) => {
      const here = offset(mark)
      const gap = here.along - offset(before).along - before.advance
      return (
        Math.abs(here.across) < first.size * 0.1 &&
        gap > -first.size * 0.6 &&
        gap < first.size * 1.5 &&
        here.along > offset(before).along
      )
    })
    // Vertical writing: each character upright under the last one. Written as one line that
    // runs down, so a reader does not break it after every character.
    const down =
      across.length > 1
        ? []
        : collect((mark, before) => {
            const here = offset(mark)
            const step = here.across - offset(before).across
            const shift =
              here.along + mark.advance / 2 - (offset(before).along + before.advance / 2)
            return (
              Math.abs(shift) < first.size * 0.25 &&
              step > first.size * 0.4 &&
              step < first.size * 2.2
            )
          })
    const vertical = down.length > 1
    const members = vertical ? down : across
    const chars: Placed[] = []
    const place = (mark: Mark) => (vertical ? offset(mark).across : offset(mark).along)
    members.forEach((mark, at) => {
      const start = place(mark)
      const next = members[at + 1]
      const nextStart = next && place(next)
      const spaced = mark.glyph.spaceAfter || next?.glyph.spaceBefore === true
      let reach = vertical ? mark.size : mark.advance
      if (nextStart !== undefined) {
        // Up to the next one, or a part of the way when a space stands between.
        const step = nextStart - start
        reach = spaced
          ? Math.min(nominalEm(mark.glyph.text) * first.size, step * 0.7)
          : Math.min(reach, step)
      }
      chars.push({ text: mark.glyph.text, at: start, advance: reach })
      if (nextStart === undefined) {
        // A space the line ends with keeps two words apart when the lines are joined.
        if (mark.glyph.spaceAfter) {
          chars.push({ text: ' ', at: start + reach, advance: first.size * 0.3 })
        }
        return
      }
      if (spaced) {
        chars.push({ text: ' ', at: start + reach, advance: nextStart - start - reach })
      }
    })
    if (vertical) {
      // Turned a quarter: the em box of the turned text covers the upright characters.
      const center = first.advance / 2
      const rise = (ASCENT - 0.5) * first.size
      lines.push({
        x: first.x + first.ux * (center - rise) + first.uy * ASCENT * first.size,
        y: first.y + first.uy * (center - rise) - first.ux * ASCENT * first.size,
        ux: -first.uy,
        uy: first.ux,
        size: first.size,
        chars,
      })
    } else {
      lines.push({
        x: first.x,
        y: first.y,
        ux: first.ux,
        uy: first.uy,
        size: first.size,
        chars,
      })
    }
    index += members.length
  }
  return lines
}
