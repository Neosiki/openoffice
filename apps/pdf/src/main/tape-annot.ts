/**
 * Tape: an opaque strip laid over a part of the page, to recall what is under it. A Square whose
 * appearance fills its whole /Rect, with /GenOfficeTape << /V 1 >>; the editors lift it on screen
 * only. What it covers stays in the file: removing content is a redaction, not this.
 */
import { PDFDict, PDFName } from 'pdf-lib'
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib'
import { roundInkCoord } from '../shared/ink-fingerprint'
import { GENOFFICE_INK_KEYS, type DrawingInput } from '../shared/ipc'
import { appendAnnot, setAuthorship } from './annot-write'

type TapeInput = Extract<DrawingInput, { kind: 'tape' }>

const TAPE = PDFName.of(GENOFFICE_INK_KEYS.tape)

/** The strip's box with its corners in order, rounded like ink; null when nothing would show */
function tapeBox(d: TapeInput): [number, number, number, number] | null {
  if (!Array.isArray(d.rect) || d.rect.length !== 4 || !d.rect.every(Number.isFinite)) return null
  const [x1, y1, x2, y2] = d.rect.map(roundInkCoord) as [number, number, number, number]
  const box: [number, number, number, number] = [
    Math.min(x1, x2),
    Math.min(y1, y2),
    Math.max(x1, x2),
    Math.max(y1, y2),
  ]
  return box[2] > box[0] && box[3] > box[1] ? box : null
}

export const tapeWritable = (d: TapeInput): boolean => tapeBox(d) !== null

export function addTapeAnnot(
  pdfDoc: PDFDocument,
  page: PDFPage,
  d: TapeInput,
  options: { author: string; nowMs?: number },
): PDFRef | null {
  const box = tapeBox(d)
  if (!box) return null
  const { context } = pdfDoc
  const [x1, y1, x2, y2] = box
  const ap = context.stream(
    `${d.color.join(' ')} rg ${x1} ${y1} ${roundInkCoord(x2 - x1)} ${roundInkCoord(y2 - y1)} re f`,
    { Type: 'XObject', Subtype: 'Form', BBox: box },
  )
  const annot = context.obj({
    Type: 'Annot',
    Subtype: 'Square',
    Rect: box,
    C: d.color,
    IC: d.color,
    BS: { W: 0 },
    F: 4,
    P: page.ref,
    AP: { N: context.register(ap) },
  })
  annot.set(TAPE, context.obj({ V: 1 }))
  setAuthorship(annot, d, options)
  const ref = context.register(annot)
  appendAnnot(pdfDoc, page, ref)
  return ref
}

export const isTape = (annot: PDFDict): boolean => annot.lookup(TAPE) instanceof PDFDict
