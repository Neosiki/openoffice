import type { zh } from './zh'

export const en = {
  pdfInkLassoHint: 'Draw around strokes with the pen to select them',
  pdfInkLassoMenu: 'Selected handwriting',
  pdfInkLassoFrame: 'Selection, drag to move',
  pdfInkLassoResize: 'Resize',
  pdfInkLassoRotate: 'Rotate',
  pdfInkLassoCopy: 'Copy',
  pdfInkLassoCut: 'Cut',
  pdfInkLassoPaste: 'Paste',
  pdfInkLassoDelete: 'Delete',
  pdfInkLassoCopied: 'Copied',
  pdfInkLassoHasReplies: 'Handwriting with replies can only be moved or deleted whole',
} as const satisfies Record<keyof typeof zh, string>
