/** What the pages of one sheet PDF share: its fonts, pictures and invisible text. */
import type { PDFDocument, PDFFont, PDFImage } from 'pdf-lib'
import { glyphPicture, type GlyphPicture } from '../../shared/glyphPicture'
import type { TextLayerWriter } from '../../shared/textLayerPdf'
import type { PdfSink, SheetPicture } from './domToPdf'
import { FaceResolver, type LoadedFace } from './fonts'
import type { PictureSources } from './visualStage'
import { IDENTITY, opacityOf, SOLID, type Matrix } from './pictureCover'
import { canvasToBlob } from '../../../tools/engine/canvasBlob'

export interface SinkOptions {
  /** Told after each picture, so its bytes can be written out and let go of. */
  readonly written?: () => Promise<void>
  /** Pictures whose address in the markup only stands for them (visualStage.ts). */
  readonly pictures?: PictureSources
}

export function createSink(
  pdf: PDFDocument,
  faces: readonly LoadedFace[],
  unseen: TextLayerWriter,
  { written = () => Promise.resolve(), pictures }: SinkOptions = {},
): PdfSink {
  const put = async (image: PDFImage): Promise<PDFImage> => {
    await image.embed()
    await written()
    return image
  }
  const glyphs = new Map<
    string,
    Promise<{ readonly image: PDFImage; readonly picture: GlyphPicture } | null>
  >()
  const fonts = new Map<LoadedFace, Promise<PDFFont>>()
  const images = new Map<string, Promise<SheetPicture | null>>()
  return {
    pdf,
    resolver: new FaceResolver(faces),
    stats: {
      pages: 0,
      cells: 0,
      textRuns: 0,
      missingGlyphs: 0,
      pictures: 0,
      skippedVisuals: 0,
    },
    font(face) {
      let font = fonts.get(face)
      if (!font) {
        font = pdf.embedFont(face.bytes, { subset: true })
        fonts.set(face, font)
      }
      return font
    },
    unseenText: (page, lines) => unseen.contentFor(page, lines),
    glyphs(document, text, style, emPx) {
      const key = `${style.weight}|${style.italic}|${style.color}|${emPx}|${style.family}|${text}`
      let made = glyphs.get(key)
      if (!made) {
        made = (async () => {
          const picture = glyphPicture(document, text, style, emPx)
          return picture && { image: await put(await pdf.embedPng(picture.png)), picture }
        })()
        glyphs.set(key, made)
      }
      return made
    },
    image(src) {
      let image = images.get(src)
      if (!image) {
        const read = pictures?.get(src) ?? (async () => (await fetch(src)).blob())
        image = embedPicture(pdf, src === '' ? null : read).then(
          async (made) => made && { ...made, image: await put(made.image) },
        )
        images.set(src, image)
      }
      return image
    },
  }
}

/** A picture's longest side when it has to be drawn anew, px. */
const REDRAWN_SIDE = 4096
/** Side at which a picture is searched for see-through parts, px. */
const LOOKED_AT_SIDE = 1024

async function embedPicture(
  pdf: PDFDocument,
  read: (() => Promise<Blob>) | null,
): Promise<SheetPicture | null> {
  if (!read) return null
  try {
    const blob = await read()
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      const image = await tried(pdf.embedJpg(bytes))
      if (image) return { image, opacity: SOLID, turn: TURNS[jpegOrientation(bytes)] ?? IDENTITY }
    }
    const drawn = await loadedImage(blob)
    const look = drawnAt(drawn, LOOKED_AT_SIDE)
    const { width, height } = look.canvas
    const opacity = opacityOf(look.getImageData(0, 0, width, height).data, width, height)
    look.canvas.width = look.canvas.height = 0
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50
    const image =
      (isPng ? await tried(pdf.embedPng(bytes)) : null) ??
      (await pdf.embedPng(await pngOf(drawnAt(drawn, REDRAWN_SIDE).canvas)))
    return { image, opacity, turn: IDENTITY }
  } catch (reason) {
    console.warn('picture left out of the PDF', reason)
    return null
  }
}

const tried = (making: Promise<PDFImage>): Promise<PDFImage | null> => making.catch(() => null)

async function loadedImage(blob: Blob): Promise<HTMLImageElement> {
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
  } finally {
    URL.revokeObjectURL(url)
  }
  return image
}

function drawnAt(image: HTMLImageElement, longest: number): CanvasRenderingContext2D {
  // An SVG without a size of its own has none to tell.
  const width = image.naturalWidth || 300
  const height = image.naturalHeight || 150
  const scale = Math.min(1, longest / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D context unavailable')
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return ctx
}

async function pngOf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, 'image/png')
  canvas.width = canvas.height = 0
  if (!blob) throw new Error('Failed to encode a picture')
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * By EXIF orientation: from a photo as it is stored to a photo as it is shown, in its unit
 * square (y down). A browser turns a photo by its camera's note, a PDF does not.
 */
const TURNS: Readonly<Record<number, Matrix>> = {
  2: [-1, 0, 0, 1, 1, 0],
  3: [-1, 0, 0, -1, 1, 1],
  4: [1, 0, 0, -1, 0, 1],
  5: [0, 1, 1, 0, 0, 0],
  6: [0, 1, -1, 0, 1, 0],
  7: [0, -1, -1, 0, 1, 1],
  8: [0, -1, 1, 0, 0, 1],
}

/** The EXIF orientation of a JPEG, 1 (upright) when it has none. */
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 2
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]
    // The picture itself starts here: no notes after it.
    if (marker === 0xda) break
    const size = view.getUint16(at + 2)
    const exif = at + 4
    if (marker === 0xe1 && exif + 14 <= bytes.length && view.getUint32(exif) === 0x45786966) {
      const tiff = exif + 6
      const little = view.getUint16(tiff) === 0x4949
      const directory = tiff + view.getUint32(tiff + 4, little)
      if (directory + 2 > bytes.length) return 1
      const count = view.getUint16(directory, little)
      for (let entry = 0; entry < count; entry += 1) {
        const place = directory + 2 + entry * 12
        if (place + 12 > bytes.length) return 1
        if (view.getUint16(place, little) === 0x0112) {
          const value = view.getUint16(place + 8, little)
          return value >= 1 && value <= 8 ? value : 1
        }
      }
      return 1
    }
    at += 2 + size
  }
  return 1
}
