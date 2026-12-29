import type { zh } from './zh'

export const en = {
  pdfFlowScanned: 'This page is a scanned picture without text.',
  pdfFlowUnreadable: 'The text of this page cannot be read correctly.',
  pdfFlowDoubtful: 'The text of this page may be out of order.',
  pdfFlowEmpty: 'This page is empty.',
  pdfFlowShowPage: 'View this page as printed',
  pdfFlowPicture: 'Picture',
  pdfFlowTable: 'Table',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
