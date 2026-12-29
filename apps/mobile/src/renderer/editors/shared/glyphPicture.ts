/**
 * Pictures of characters no bundled font has (Hanja, kana, emoji), drawn with
 * the device's own fonts. A web view draws with those fonts but does not hand
 * out their files, so a PDF cannot embed them: it gets a small transparent
 * picture of the characters instead, with invisible text in the same place.
 */

export interface GlyphPicture {
  readonly png: Uint8Array
  /** Box of the picture around the text's start on the baseline, in em, y up. */
  readonly left: number
  readonly bottom: number
  readonly width: number
  readonly height: number
}

export interface GlyphPictureStyle {
  /** CSS font-family list. */
  readonly family: string
  readonly weight: string
  readonly italic: boolean
  /** CSS color. */
  readonly color: string
}

/** Room around the text for what leans or hangs out of its line, em. */
const SIDE = 0.25
const ASCENT = 1.2
const DESCENT = 0.5
/** Wider pictures are refused; the caller splits the text. */
const MAX_SIDE_PX = 4096

/** No font has a glyph for it: what a device draws here is its mark for a missing one. */
const NEVER_ASSIGNED = '\u{10fffe}'

function draw(
  document: Document,
  text: string,
  style: GlyphPictureStyle,
  emPx: number,
): { canvas: HTMLCanvasElement; pixels: Uint8ClampedArray } | null {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const font = `${style.italic ? 'italic ' : ''}${style.weight} ${emPx}px ${style.family}`
  ctx.font = font
  const advance = ctx.measureText(text).width
  const width = Math.ceil(advance + 2 * SIDE * emPx)
  const height = Math.ceil((ASCENT + DESCENT) * emPx)
  if (width > MAX_SIDE_PX || height > MAX_SIDE_PX || width < 1) return null
  canvas.width = width
  canvas.height = height
  // Setting the size clears the context's state.
  ctx.font = font
  ctx.fillStyle = style.color
  ctx.fillText(text, SIDE * emPx, ASCENT * emPx)
  return { canvas, pixels: ctx.getImageData(0, 0, width, height).data }
}

function hasInk(pixels: Uint8ClampedArray): boolean {
  for (let alpha = 3; alpha < pixels.length; alpha += 4) {
    if ((pixels[alpha] as number) > 0) return true
  }
  return false
}

const same = (one: Uint8ClampedArray, other: Uint8ClampedArray): boolean =>
  one.length === other.length && one.every((value, index) => value === other[index])

/** Whether the device can draw `character`: something appears, and not its missing-glyph mark. */
export function deviceHasGlyph(
  document: Document,
  character: string,
  style: GlyphPictureStyle,
): boolean {
  const own = draw(document, character, style, 32)
  if (!own || !hasInk(own.pixels)) return false
  const missing = draw(document, NEVER_ASSIGNED, style, 32)
  return !missing || !same(own.pixels, missing.pixels)
}

/**
 * `text` as a picture with `emPx` pixels to the em, or null when nothing of it
 * would be seen. `document` is the one the text was laid out in, so the same
 * fonts answer and the text is as wide as it was measured.
 */
export function glyphPicture(
  document: Document,
  text: string,
  style: GlyphPictureStyle,
  emPx: number,
): GlyphPicture | null {
  const drawn = draw(document, text, style, emPx)
  if (!drawn || !hasInk(drawn.pixels)) return null
  const { canvas } = drawn
  const url = canvas.toDataURL('image/png')
  const width = canvas.width / emPx
  const height = canvas.height / emPx
  canvas.width = 0
  canvas.height = 0
  const png = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (char) => char.charCodeAt(0))
  return { png, left: -SIDE, bottom: ASCENT - height, width, height }
}
