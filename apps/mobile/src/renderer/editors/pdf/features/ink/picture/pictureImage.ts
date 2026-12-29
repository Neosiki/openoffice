// The images of pictures on the pages: a photo made ready to put in, one decoded to be drawn at the
// size it is shown, cut or copied. Whole photos are large when decoded (16 MB at 2048 px), so they
// are decoded one after another and never kept: a page keeps a canvas of the size on the screen.
import type { PictureImage } from '../../../../../../../../pdf/src/main/picture-annot'
import { canvasToBlob } from '../../../../../tools/engine/canvasBlob'
import { fileToCanvas } from '../../sign/picture'
import type { PictureCrop, PictureDrawing } from './pictureModel'

/** Longest side of a picture put into a document, px. */
export const MAX_PICTURE_PX = 2048
const JPEG_QUALITY = 0.9

/** As a drawing holds it (base64), or as the engine reads it from the file. */
export type PictureSource = Pick<PictureDrawing, 'image' | 'format'> | PictureImage

export interface NewPicture extends Pick<PictureDrawing, 'image' | 'format'> {
  readonly width: number
  readonly height: number
}

let last: Promise<unknown> = Promise.resolve()

/** Waits for the pictures asked for before. */
function oneByOne<T>(job: () => Promise<T>): Promise<T> {
  const running = last.then(job, job)
  last = running.catch(() => {})
  return running
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

function free(canvas: HTMLCanvasElement) {
  // iOS WebKit keeps the memory of a canvas until the garbage collector comes by
  canvas.width = 0
  canvas.height = 0
}

async function encoded(
  canvas: HTMLCanvasElement,
  format: PictureDrawing['format'],
): Promise<NewPicture> {
  const blob = await canvasToBlob(canvas, `image/${format}`, JPEG_QUALITY)
  // a browser answers in PNG for what it cannot write
  if (!blob || blob.type !== `image/${format}`) throw new Error('could not encode the picture')
  const image = base64Of(new Uint8Array(await blob.arrayBuffer()))
  return { image, format, width: canvas.width, height: canvas.height }
}

function seeThrough(canvas: HTMLCanvasElement): boolean {
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! < 255) return true
  return false
}

/**
 * A picked photo as the document takes it: upright (the browser applies the turn its camera wrote
 * down), at most `MAX_PICTURE_PX` long, JPEG unless something shows through it. Null when the
 * phone cannot read the file.
 */
export function pictureFromFile(file: File): Promise<NewPicture | null> {
  return oneByOne(async () => {
    const canvas = await fileToCanvas(file, MAX_PICTURE_PX)
    if (!canvas) return null
    try {
      const clear = file.type !== 'image/jpeg' && seeThrough(canvas)
      return await encoded(canvas, clear ? 'png' : 'jpeg')
    } catch {
      return null
    } finally {
      free(canvas)
    }
  })
}

const decode = (source: PictureSource): Promise<ImageBitmap> =>
  source.format === 'rgba'
    ? createImageBitmap(
        new ImageData(new Uint8ClampedArray(source.pixels), source.width, source.height),
      )
    : createImageBitmap(
        new Blob([('image' in source ? bytesOf(source.image) : source.bytes) as BlobPart], {
          type: `image/${source.format}`,
        }),
      )

/** Draws the picture into `canvas` at `width` × `height` px, or smaller when it has fewer. */
export function drawPicture(
  source: PictureSource,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  wanted: () => boolean,
): Promise<boolean> {
  return oneByOne(async () => {
    if (!wanted()) return false
    const bitmap = await decode(source)
    try {
      if (!wanted()) return false
      const k = Math.min(1, bitmap.width / width, bitmap.height / height)
      canvas.width = Math.max(1, Math.round(width * k))
      canvas.height = Math.max(1, Math.round(height * k))
      const ctx = canvas.getContext('2d')
      if (!ctx) return false
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return true
    } finally {
      bitmap.close()
    }
  })
}

/** What a crop leaves, encoded anew: the pixels cut off are in it no more. */
export function cutPicture(source: PictureSource, crop: PictureCrop): Promise<NewPicture> {
  return oneByOne(async () => {
    const bitmap = await decode(source)
    const canvas = document.createElement('canvas')
    try {
      const [x, y] = [Math.round(crop.left * bitmap.width), Math.round(crop.top * bitmap.height)]
      canvas.width = Math.max(1, Math.round(crop.right * bitmap.width) - x)
      canvas.height = Math.max(1, Math.round(crop.bottom * bitmap.height) - y)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('no canvas')
      ctx.drawImage(bitmap, -x, -y)
      return await encoded(canvas, source.format === 'jpeg' ? 'jpeg' : 'png')
    } finally {
      bitmap.close()
      free(canvas)
    }
  })
}

/** The whole picture as a drawing holds it. */
export async function asDrawing(
  source: PictureSource,
): Promise<Pick<PictureDrawing, 'image' | 'format'>> {
  if ('image' in source) return source
  if (source.format === 'jpeg') return { image: base64Of(source.bytes), format: 'jpeg' }
  const { image, format } = await cutPicture(source, { left: 0, top: 0, right: 1, bottom: 1 })
  return { image, format }
}

// ── small ones for the page previews ────────────────────────────────────────

const SMALL_PX = 320
const SMALL_KEPT = 24
/** By image, the ones drawn last at the end. */
const small = new Map<unknown, { readonly canvas: HTMLCanvasElement; ready: boolean }>()

/** The picture small, when it is decoded; else it is on its way and `ready` is called once. */
export function smallPicture(source: PictureSource, ready: () => void): HTMLCanvasElement | null {
  const key = 'image' in source ? source.image : source
  const known = small.get(key)
  const entry = known ?? { canvas: document.createElement('canvas'), ready: false }
  small.delete(key)
  small.set(key, entry)
  if (known) return entry.ready ? entry.canvas : null
  if (small.size > SMALL_KEPT) small.delete(small.keys().next().value)
  void drawPicture(source, entry.canvas, SMALL_PX, SMALL_PX, () => true).then(
    (drawn) => {
      entry.ready = drawn
      if (drawn) ready()
    },
    () => {},
  )
  return null
}
