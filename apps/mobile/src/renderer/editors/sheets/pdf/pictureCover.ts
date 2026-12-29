/**
 * What the pictures over a sheet's cells hide. A text wholly under opaque
 * picture is not seen on the page and stays out of the PDF; under a see-through
 * part of a picture (a seal, a cut-out) it is seen and stays in.
 */
import type { Box } from './textVisibility'

/** x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = readonly [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** `outer` after `inner`. */
export function multiply(outer: Matrix, inner: Matrix): Matrix {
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

export function invert([a, b, c, d, e, f]: Matrix): Matrix | null {
  const det = a * d - b * c
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** How much of a picture is see-through: `at` takes 0..1 from its top left. */
export interface Opacity {
  /** Whether nothing shows through at that point. */
  at(u: number, v: number): boolean
}

export const SOLID: Opacity = { at: () => true }

export interface Cover {
  /** From page px to the picture's unit square (0..1, y down). */
  readonly toPicture: Matrix
  /** Page px the picture is cut to. */
  readonly clip: Box
  readonly opacity: Opacity
}

/** Page px between two points looked at. */
const STEP = 0.75

export class PictureCovers {
  constructor(private readonly covers: readonly Cover[]) {}

  /** Whether `box` is hidden: every point of it lies under some opaque picture. */
  hides(box: Box): 'all' | 'part' | 'none' {
    const near = this.covers.filter(
      ({ clip }) =>
        clip.left < box.left + box.width &&
        clip.left + clip.width > box.left &&
        clip.top < box.top + box.height &&
        clip.top + clip.height > box.top,
    )
    if (near.length === 0) return 'none'
    const columns = Math.max(3, Math.ceil(box.width / STEP))
    const rows = Math.max(3, Math.ceil(box.height / STEP))
    let hidden = 0
    for (let row = 0; row <= rows; row += 1) {
      for (let column = 0; column <= columns; column += 1) {
        const x = box.left + (box.width * column) / columns
        const y = box.top + (box.height * row) / rows
        if (near.some((cover) => opaqueAt(cover, x, y))) hidden += 1
        // Something of it shows and something is hidden: no need to look on.
        else if (hidden > 0) return 'part'
      }
    }
    return hidden === 0 ? 'none' : hidden === (rows + 1) * (columns + 1) ? 'all' : 'part'
  }
}

/** Rounding of boxes to the edge of a picture, page px. */
const EDGE = 0.4

function opaqueAt({ toPicture, clip, opacity }: Cover, x: number, y: number): boolean {
  if (
    x < clip.left - EDGE ||
    x > clip.left + clip.width + EDGE ||
    y < clip.top - EDGE ||
    y > clip.top + clip.height + EDGE
  )
    return false
  const [a, b, c, d, e, f] = toPicture
  const u = a * x + c * y + e
  const v = b * x + d * y + f
  const slackU = EDGE * Math.hypot(a, c)
  const slackV = EDGE * Math.hypot(b, d)
  if (u < -slackU || u > 1 + slackU || v < -slackV || v > 1 + slackV) return false
  return opacity.at(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)))
}

/** Opaque enough that nobody sees through (of 255). */
const OPAQUE = 250

/** The see-through parts of a drawn picture, from its RGBA pixels. */
export function opacityOf(pixels: Uint8ClampedArray, width: number, height: number): Opacity {
  let solid = true
  for (let alpha = 3; alpha < pixels.length && solid; alpha += 4) {
    solid = (pixels[alpha] as number) >= OPAQUE
  }
  if (solid) return SOLID
  // One bit a pixel: every picture of the sheet is kept until the PDF is done.
  const bits = new Uint8Array(Math.ceil((width * height) / 8))
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    if ((pixels[pixel * 4 + 3] as number) >= OPAQUE)
      bits[pixel >> 3] = (bits[pixel >> 3] as number) | (1 << (pixel & 7))
  }
  const at = (x: number, y: number) => {
    const pixel = y * width + x
    return ((bits[pixel >> 3] as number) & (1 << (pixel & 7))) !== 0
  }
  return {
    at(u, v) {
      const x = Math.min(width - 1, Math.floor(u * width))
      const y = Math.min(height - 1, Math.floor(v * height))
      // The neighbors too: the picture is looked at coarser than it is printed.
      return (
        at(x, y) &&
        at(Math.max(0, x - 1), y) &&
        at(Math.min(width - 1, x + 1), y) &&
        at(x, Math.max(0, y - 1)) &&
        at(x, Math.min(height - 1, y + 1))
      )
    },
  }
}
