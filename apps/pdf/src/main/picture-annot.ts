/**
 * Pictures the person puts on a page: a Stamp whose appearance draws one image, with
 * /GenOfficePicture << /V 1 /Box [x1 y1 x2 y2] /Angle degrees >>. The box is the picture's before
 * it is turned about its centre. Placing a saved one anew changes /Rect, the appearance's /Matrix
 * and /BBox scale and that key; the image stays the object it was, byte for byte.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFContext,
  type PDFPage,
} from 'pdf-lib'
import { roundInkCoord } from '../shared/ink-fingerprint'
import {
  GENOFFICE_INK_KEYS,
  type AnnotMoveFailure,
  type DrawingInput,
  type PictureMoveInput,
  type PicturePlace,
} from '../shared/ipc'
import type { SavedPictureRead } from '../shared/saved-annots'
import { annotsOf, appendAnnot, pdfTextOf, setAuthorship } from './annot-write'

type PictureInput = Extract<DrawingInput, { kind: 'picture' }>
type Box = [number, number, number, number]

const PICTURE = PDFName.of(GENOFFICE_INK_KEYS.picture)

/** The place with its corners in order and its angle in (-180, 180]; null when it has no size */
function cleanPlace(place: PicturePlace): { box: Box; angle: number } | null {
  const { box, angle } = place
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) return null
  if (!Number.isFinite(angle)) return null
  const [a, b, c, d] = box
  const clean: Box = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)].map(
    roundInkCoord,
  ) as Box
  if (!(clean[2] > clean[0] && clean[3] > clean[1])) return null
  const turn = roundInkCoord(((angle % 360) + 360) % 360)
  return { box: clean, angle: turn > 180 ? roundInkCoord(turn - 360) : turn }
}

export const pictureWritable = (place: PicturePlace): boolean => cleanPlace(place) !== null

/** What a place says of the appearance: a w × h form turned about its centre into page space */
function geometry(box: Box, angle: number): { matrix: number[]; rect: Box; w: number; h: number } {
  const w = roundInkCoord(box[2] - box[0])
  const h = roundInkCoord(box[3] - box[1])
  const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
  const exact = angle % 90 === 0
  const rad = (angle * Math.PI) / 180
  // quarter turns without the noise of cos(90°)
  const cos = exact ? Math.round(Math.cos(rad)) : Math.cos(rad)
  const sin = exact ? Math.round(Math.sin(rad)) : Math.sin(rad)
  const matrix = [
    cos,
    sin,
    -sin,
    cos,
    cx - (cos * w) / 2 + (sin * h) / 2,
    cy - (sin * w) / 2 - (cos * h) / 2,
  ]
  const halfW = (Math.abs(cos) * w + Math.abs(sin) * h) / 2
  const halfH = (Math.abs(sin) * w + Math.abs(cos) * h) / 2
  const rect = [cx - halfW, cy - halfH, cx + halfW, cy + halfH].map(roundInkCoord) as Box
  return { matrix: matrix.map((v) => Math.round(v * 1e5) / 1e5 || 0), rect, w, h }
}

const pictureKey = (context: PDFContext, box: Box, angle: number): PDFDict =>
  context.obj({ V: 1, Box: box, Angle: angle })

export async function addPictureAnnot(
  pdfDoc: PDFDocument,
  page: PDFPage,
  d: PictureInput,
  options: { author: string; nowMs?: number },
): Promise<PDFRef | null> {
  const place = cleanPlace(d)
  if (!place) return null
  const image =
    d.format === 'jpeg' ? await pdfDoc.embedJpg(d.image) : await pdfDoc.embedPng(d.image)
  const { context } = pdfDoc
  const { matrix, rect, w, h } = geometry(place.box, place.angle)
  const ap = context.stream(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, w, h],
    Matrix: matrix,
    Resources: { XObject: { Im0: image.ref } },
  })
  const annot = context.obj({
    Type: 'Annot',
    Subtype: 'Stamp',
    Rect: rect,
    F: 4,
    P: page.ref,
    AP: { N: context.register(ap) },
  })
  annot.set(PICTURE, pictureKey(context, place.box, place.angle))
  setAuthorship(annot, d, options)
  const ref = context.register(annot)
  appendAnnot(pdfDoc, page, ref)
  return ref
}

function numbers(value: unknown, length: number): number[] | null {
  if (!(value instanceof PDFArray) || value.size() !== length) return null
  const out: number[] = []
  for (let i = 0; i < length; i++) {
    const n = value.lookup(i)
    if (!(n instanceof PDFNumber)) return null
    out.push(n.asNumber())
  }
  return out
}

/** The place this app wrote for a Stamp; null for any other annotation */
function placeOf(dict: PDFDict): { box: Box; angle: number } | null {
  if (dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Stamp')) return null
  const key = dict.lookup(PICTURE)
  if (!(key instanceof PDFDict)) return null
  const box = numbers(key.lookup(PDFName.of('Box')), 4)
  const angle = key.lookup(PDFName.of('Angle'))
  if (!box || !(angle instanceof PDFNumber)) return null
  return cleanPlace({ box: box as Box, angle: angle.asNumber() })
}

/**
 * This app's pictures on a page, for the editors to select and place. One whose /Rect no longer
 * is where its key says (another app moved it) is left out: it would jump back when touched.
 */
export function readPictureAnnots(
  pdfDoc: PDFDocument,
  pageIndex: number,
  locked: (dict: PDFDict) => boolean,
): SavedPictureRead[] {
  const page = pdfDoc.getPages()[pageIndex]
  const annots = page && annotsOf(page)
  if (!annots) return []
  const out: SavedPictureRead[] = []
  for (let i = 0; i < annots.size(); i++) {
    const ref = annots.get(i)
    const dict = pdfDoc.context.lookup(ref)
    if (!(ref instanceof PDFRef) || !(dict instanceof PDFDict)) continue
    const place = placeOf(dict)
    const rect = numbers(dict.lookup(PDFName.of('Rect')), 4) as Box | null
    if (!place || !rect || !near(rect, geometry(place.box, place.angle).rect)) continue
    const author = pdfTextOf(pdfDoc.context.lookup(dict.get(PDFName.of('T'))))
    out.push({
      type: 'stamp',
      pageIndex,
      objNum: ref.objectNumber,
      rect,
      hasReplies: false,
      signature: false,
      ...place,
      ...(locked(dict) ? { locked: true as const } : {}),
      ...(author !== undefined ? { authorRaw: author } : {}),
    })
  }
  return out
}

/** A picture's image: the JPEG it was put in as, or its pixels (row by row, 4 bytes each) */
export type PictureImage =
  | { format: 'jpeg'; bytes: Uint8Array }
  | { format: 'rgba'; width: number; height: number; pixels: Uint8Array }

/** One byte a channel, as the writer above embeds a PNG; null for any other layout */
function samplesOf(
  image: PDFRawStream,
): { width: number; height: number; channels: 1 | 3; data: Uint8Array } | null {
  const number = (key: string) => {
    const value = image.dict.lookup(PDFName.of(key))
    return value instanceof PDFNumber ? value.asNumber() : 0
  }
  const space = image.dict.lookup(PDFName.of('ColorSpace'))
  const channels =
    space === PDFName.of('DeviceRGB') ? 3 : space === PDFName.of('DeviceGray') ? 1 : null
  const [width, height] = [number('Width'), number('Height')]
  if (!channels || number('BitsPerComponent') !== 8 || width <= 0 || height <= 0) return null
  const data = decodePDFRawStream(image).decode()
  return data.length >= width * height * channels ? { width, height, channels, data } : null
}

/**
 * The image of a saved picture, to show it while it is dragged, to crop and to copy it. Null when
 * the picture is gone or another app stored it anew in a way this does not read.
 */
export function readPictureImage(
  pdfDoc: PDFDocument,
  pageIndex: number,
  objNum: number,
): PictureImage | null {
  const page = pdfDoc.getPages()[pageIndex]
  const ref = (page && annotsOf(page))
    ?.asArray()
    .find((r): r is PDFRef => r instanceof PDFRef && r.objectNumber === objNum)
  const annot = ref && pdfDoc.context.lookup(ref)
  if (!(annot instanceof PDFDict) || !placeOf(annot)) return null
  const appearance = annot.lookupMaybe(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'))
  const image =
    appearance instanceof PDFStream
      ? appearance.dict
          .lookupMaybe(PDFName.of('Resources'), PDFDict)
          ?.lookupMaybe(PDFName.of('XObject'), PDFDict)
          ?.lookup(PDFName.of('Im0'))
      : undefined
  if (!(image instanceof PDFRawStream)) return null
  if (image.dict.lookup(PDFName.of('Filter')) === PDFName.of('DCTDecode')) {
    return { format: 'jpeg', bytes: image.contents.slice() }
  }
  try {
    const color = samplesOf(image)
    if (!color) return null
    const mask = image.dict.lookup(PDFName.of('SMask'))
    const alpha = mask instanceof PDFRawStream ? samplesOf(mask) : null
    if (mask && (!alpha || alpha.width !== color.width || alpha.height !== color.height))
      return null
    const { width, height, channels, data } = color
    const pixels = new Uint8Array(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      for (let c = 0; c < 3; c++) pixels[i * 4 + c] = data[i * channels + (channels === 3 ? c : 0)]!
      pixels[i * 4 + 3] = alpha ? alpha.data[i]! : 255
    }
    return { format: 'rgba', width, height, pixels }
  } catch {
    // a filter pdf-lib does not know
    return null
  }
}

const near = (a: Box, b: Box): boolean => a.every((v, i) => Math.abs(v - b[i]!) <= 0.5)

/**
 * Places saved pictures anew in the bytes on disk (object numbers and /Rect address them, so this
 * runs before any stage that may renumber objects). One that is not found as described is skipped
 * and reported; with nothing placed the input bytes return.
 */
export async function applyPictureMoves(
  bytes: Uint8Array,
  moves: readonly PictureMoveInput[],
): Promise<{ bytes: Uint8Array; failures: AnnotMoveFailure[] }> {
  const failures: AnnotMoveFailure[] = []
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const pages = doc.getPages()
  let placed = 0
  moves.forEach((move, moveIndex) => {
    const fail = (reason: string) =>
      failures.push({ moveIndex, pageIndex: move.pageIndex, objNum: move.objNum, reason })
    const place = cleanPlace(move)
    if (!place) return fail('invalid-place')
    const annots = pages[move.pageIndex] && annotsOf(pages[move.pageIndex]!)
    const ref = annots
      ?.asArray()
      .find((r): r is PDFRef => r instanceof PDFRef && r.objectNumber === move.objNum)
    const dict = ref && doc.context.lookup(ref)
    const rect = dict instanceof PDFDict ? numbers(dict.lookup(PDFName.of('Rect')), 4) : null
    if (!(dict instanceof PDFDict) || !placeOf(dict) || !rect || !near(rect as Box, move.rect))
      return fail('not-found')
    const appearance = dict.lookupMaybe(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'))
    if (!(appearance instanceof PDFStream)) return fail('not-found')
    // The form keeps drawing the picture at its first size: the matrix carries the new one
    const first = numbers(appearance.dict.lookup(PDFName.of('BBox')), 4)
    if (!first || !(first[2]! > 0 && first[3]! > 0)) return fail('not-found')
    const { matrix, rect: next, w, h } = geometry(place.box, place.angle)
    const [sx, sy] = [w / first[2]!, h / first[3]!]
    const scaled = [
      matrix[0]! * sx,
      matrix[1]! * sx,
      matrix[2]! * sy,
      matrix[3]! * sy,
      matrix[4]!,
      matrix[5]!,
    ].map((v) => Math.round(v * 1e6) / 1e6 || 0)
    appearance.dict.set(PDFName.of('Matrix'), doc.context.obj(scaled))
    dict.set(PDFName.of('Rect'), doc.context.obj(next))
    dict.set(PICTURE, pictureKey(doc.context, place.box, place.angle))
    placed++
  })
  if (placed === 0) return { bytes, failures }
  return {
    bytes: await doc.save({ useObjectStreams: false, updateFieldAppearances: false }),
    failures,
  }
}
