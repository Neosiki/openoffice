/**
 * Saved annotations in an editable shape (spec S12, S11, S13 "margins"): the
 * pen, shape and text-box annotations of the asked pages, plus each page's
 * margin record, as the read model in ../shared/saved-annots.ts.
 *
 * Reading only; the bytes are not changed. Runs on pdf-lib alone, so the PC
 * main process (`pdf:saved-annots`) and the phone's engine worker
 * (`readSavedAnnots`) call the same code.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'
import type {
  PdfRect,
  Rgb,
  SavedEditableAnnot,
  SavedMarginAnnot,
  SavedPageAnnots,
  SavedShapeRead,
  SavedShapeSubtype,
} from '../shared/saved-annots'
import { readFreeTextAnnots } from './freetext-annot'
import { readInkAnnots } from './ink-annot'
import { marginBoxChanged, readOriginalBox, rectOutsideBox } from './page-margin'
import { decryptDocument } from './pdf-crypt'
import { hasSignatureMark } from './signature-mark'

const SHAPE_SUBTYPES: Readonly<Record<string, SavedShapeSubtype>> = {
  Square: 'square',
  Circle: 'circle',
  Line: 'line',
  Polygon: 'polygon',
  PolyLine: 'polyline',
}

export interface ReadEditableAnnotsOptions {
  /** The session's user password of a protected file */
  password?: string
}

/**
 * The asked pages that exist, each once, in the asked order. A protected file
 * answers none without `password` (its strings cannot be read without the key);
 * a wrong password throws like the save does. A file pdf-lib cannot read
 * answers none.
 */
export async function readEditableAnnots(
  bytes: Uint8Array,
  pages: readonly number[],
  options: ReadEditableAnnotsOptions = {},
): Promise<SavedPageAnnots[]> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  } catch {
    return []
  }
  if (doc.isEncrypted) {
    if (options.password === undefined) return []
    const opened = await decryptDocument(bytes, options.password)
    try {
      doc = await PDFDocument.load(opened.bytes, { updateMetadata: false })
    } catch {
      return []
    }
  }
  return readEditableAnnotsOf(doc, pages)
}

/** readEditableAnnots on an already loaded (plain) document */
export function readEditableAnnotsOf(
  doc: PDFDocument,
  pages: readonly number[],
): SavedPageAnnots[] {
  const count = doc.getPageCount()
  const seen = new Set<number>()
  const out: SavedPageAnnots[] = []
  for (const pageIndex of pages) {
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= count) continue
    if (seen.has(pageIndex)) continue
    seen.add(pageIndex)
    out.push(readPage(doc, pageIndex))
  }
  return out
}

interface AnnotEntry {
  ref: PDFRef | null
  dict: PDFDict
}

function pageEntries(doc: PDFDocument, page: PDFPage): AnnotEntry[] {
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  if (!annots) return []
  const out: AnnotEntry[] = []
  for (let i = 0; i < annots.size(); i++) {
    const raw = annots.get(i)
    const dict = doc.context.lookupMaybe(raw, PDFDict)
    if (dict) out.push({ ref: raw instanceof PDFRef ? raw : null, dict })
  }
  return out
}

function readPage(doc: PDFDocument, pageIndex: number): SavedPageAnnots {
  const page = doc.getPage(pageIndex)
  const entries = pageEntries(doc, page)
  const repliedTo = new Set<number>()
  for (const { dict } of entries) {
    const irt = dict.get(PDFName.of('IRT'))
    if (irt instanceof PDFRef) repliedTo.add(irt.objectNumber)
  }

  const inks = new Map(readInkAnnots(doc, pageIndex).map((a) => [a.objNum, a]))
  const texts = new Map(readFreeTextAnnots(doc, pageIndex).map((a) => [a.objNum, a]))

  const annots: SavedEditableAnnot[] = []
  for (const { ref, dict } of entries) {
    if (!ref) continue
    const objNum = ref.objectNumber
    const ink = inks.get(objNum)
    if (ink) {
      const { inkHighlight, ...rest } = ink
      const opacity = opacityOf(doc, dict)
      annots.push({
        ...rest,
        type: 'ink',
        pageIndex,
        inkHighlight,
        ...(opacity !== undefined ? { opacity } : {}),
      })
      continue
    }
    const text = texts.get(objNum)
    if (text) {
      annots.push({ ...text, type: 'freetext', signature: signatureOf(dict) })
      continue
    }
    const shape = readShape(doc, dict, pageIndex, objNum, repliedTo.has(objNum))
    if (shape) annots.push(shape)
  }

  const original = readOriginalBox(page)
  const marginAnnots: SavedMarginAnnot[] = []
  if (original) {
    const visible = original.cropBox ?? original.mediaBox
    for (const { ref, dict } of entries) {
      const subtype = dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      if (!subtype || subtype === 'Popup') continue
      const rect = numbersOf(doc, dict.get(PDFName.of('Rect')))
      if (!rect || rect.length !== 4) continue
      const box = normalized(rect as PdfRect)
      if (!rectOutsideBox(box, visible)) continue
      marginAnnots.push({ objNum: ref ? ref.objectNumber : null, subtype, rect: box })
    }
  }

  return {
    pageIndex,
    annots,
    originalBox: original
      ? { mediaBox: original.mediaBox, cropBox: original.cropBox, expanded: original.expanded }
      : null,
    marginBoxChanged: marginBoxChanged(page),
    marginAnnots,
  }
}

function readShape(
  doc: PDFDocument,
  dict: PDFDict,
  pageIndex: number,
  objNum: number,
  hasReplies: boolean,
): SavedShapeRead | null {
  const subtypeName = dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
  const type = subtypeName ? SHAPE_SUBTYPES[subtypeName] : undefined
  if (!type) return null
  const rawRect = numbersOf(doc, dict.get(PDFName.of('Rect')))
  if (!rawRect || rawRect.length !== 4) return null
  const rect = normalized(rawRect as PdfRect)
  const width = widthOf(doc, dict)

  let points: number[] | undefined
  if (type === 'square' || type === 'circle') {
    const rd = numbersOf(doc, dict.get(PDFName.of('RD')))
    const [l, b, r, t] = rd && rd.length === 4 ? rd : [width / 2, width / 2, width / 2, width / 2]
    const box: PdfRect = [rect[0] + l!, rect[1] + b!, rect[2] - r!, rect[3] - t!]
    // an inset wider than the rect leaves the rect itself
    points = box[0] <= box[2] && box[1] <= box[3] ? box : [...rect]
  } else if (type === 'line') {
    const l = numbersOf(doc, dict.get(PDFName.of('L')))
    if (l && l.length === 4) points = l
  } else {
    const v = numbersOf(doc, dict.get(PDFName.of('Vertices')))
    if (v && v.length >= 4 && v.length % 2 === 0) points = v
  }
  if (!points) return null

  const out: SavedShapeRead = {
    type,
    pageIndex,
    objNum,
    rect,
    hasReplies,
    signature: signatureOf(dict),
    color: colorOf(numbersOf(doc, dict.get(PDFName.of('C')))),
    interiorColor: colorOf(numbersOf(doc, dict.get(PDFName.of('IC')))),
    width,
    points,
  }
  if (type === 'line' || type === 'polyline') {
    const le = doc.context.lookupMaybe(dict.get(PDFName.of('LE')), PDFArray)
    const names = le?.asArray().map((n) => (n instanceof PDFName ? n.decodeText() : null))
    if (names && names.length === 2 && names[0] && names[1]) out.lineEndings = [names[0], names[1]]
  }
  const opacity = opacityOf(doc, dict)
  if (opacity !== undefined) out.opacity = opacity
  const contents = textOf(doc, dict.get(PDFName.of('Contents')))
  if (contents) out.contents = contents
  const author = textOf(doc, dict.get(PDFName.of('T')))
  if (author !== undefined) out.authorRaw = author
  const created = textOf(doc, dict.get(PDFName.of('CreationDate')))
  if (created !== undefined) out.creationDateRaw = created
  return out
}

function signatureOf(dict: PDFDict): boolean {
  return hasSignatureMark(dict) || dict.get(PDFName.of('GenOfficeFormField')) !== undefined
}

function resolved(doc: PDFDocument, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? doc.context.lookup(value) : value
}

function numberOf(doc: PDFDocument, value: PDFObject | undefined): number | undefined {
  const v = resolved(doc, value)
  return v instanceof PDFNumber && Number.isFinite(v.asNumber()) ? v.asNumber() : undefined
}

/** A numeric array, or undefined when it is missing or any entry is not a number */
function numbersOf(doc: PDFDocument, value: PDFObject | undefined): number[] | undefined {
  const array = resolved(doc, value)
  if (!(array instanceof PDFArray)) return undefined
  const out: number[] = []
  for (const entry of array.asArray()) {
    const n = numberOf(doc, entry)
    if (n === undefined) return undefined
    out.push(n)
  }
  return out
}

function textOf(doc: PDFDocument, value: PDFObject | undefined): string | undefined {
  const v = resolved(doc, value)
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined
}

/** /C or /IC as RGB (gray and CMYK converted); null when absent or empty */
function colorOf(components: number[] | undefined): Rgb | null {
  if (components?.length === 3) return [components[0]!, components[1]!, components[2]!]
  if (components?.length === 1) return [components[0]!, components[0]!, components[0]!]
  if (components?.length === 4) {
    const [c, m, y, k] = components as [number, number, number, number]
    return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
  }
  return null
}

function widthOf(doc: PDFDocument, dict: PDFDict): number {
  const bs = resolved(doc, dict.get(PDFName.of('BS')))
  const bsWidth = bs instanceof PDFDict ? numberOf(doc, bs.get(PDFName.of('W'))) : undefined
  if (bsWidth !== undefined) return bsWidth
  const border = numbersOf(doc, dict.get(PDFName.of('Border')))
  if (border && border.length >= 3) return border[2]!
  return 1
}

/** /CA when it is a number below 1 (and not below 0) */
function opacityOf(doc: PDFDocument, dict: PDFDict): number | undefined {
  const ca = numberOf(doc, dict.get(PDFName.of('CA')))
  return ca !== undefined && ca >= 0 && ca < 1 ? ca : undefined
}

function normalized([x1, y1, x2, y2]: PdfRect): PdfRect {
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]
}
