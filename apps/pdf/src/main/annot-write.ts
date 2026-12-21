/**
 * Small writers every annotation stage of the save shares (save-pdf.ts and the
 * ink-tool writers ink-annot.ts and freetext-annot.ts). Only pdf-lib and shared
 * TS, so they run in the PC main process and in the phone's engine worker alike.
 */
import { PDFArray, PDFHexString, PDFName, PDFString } from 'pdf-lib'
import type { PDFDict, PDFDocument, PDFPage, PDFRef } from 'pdf-lib'
import { VISUAL_SIGNATURE_CONTENT_PREFIX } from '../shared/ipc'

/** Epoch ms → PDF date string in local time, e.g. D:20260812175959+08'00' */
export function pdfDateString(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return (
    `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` +
    `${sign}${p(Math.floor(abs / 60))}'${p(abs % 60)}'`
  )
}

/** Append an annotation reference to the page's /Annots (created when missing) */
export function appendAnnot(pdfDoc: PDFDocument, page: PDFPage, annotRef: PDFRef): void {
  const existing = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  if (existing) existing.push(annotRef)
  else page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([annotRef]))
}

/**
 * Bind a visual signature to its AcroForm field: /GenOfficeFormField names the
 * field and /Contents carries the marker text the reader matches. Nothing is
 * written without a field name.
 */
export function setVisualSignatureMetadata(annot: PDFDict, fieldName: string | undefined): void {
  if (!fieldName) return
  annot.set(PDFName.of('GenOfficeFormField'), PDFHexString.fromText(fieldName))
  annot.set(
    PDFName.of('Contents'),
    PDFHexString.fromText(`${VISUAL_SIGNATURE_CONTENT_PREFIX}${fieldName}`),
  )
}

/**
 * A string copied as read (a rewrite's old /T or /CreationDate): a plain literal
 * when it needs no escaping, else UTF-16 hex, so the decoded text stays the same.
 */
export function stringAsRead(s: string): PDFString | PDFHexString {
  return /^[\x20-\x7e]*$/.test(s) && !/[()\\]/.test(s) ? PDFString.of(s) : PDFHexString.fromText(s)
}
