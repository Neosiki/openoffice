import type { zh } from './zh'

export const de = {
  pdfFlowScanned: 'Diese Seite ist ein gescanntes Bild ohne Text.',
  pdfFlowUnreadable: 'Der Text dieser Seite kann nicht richtig gelesen werden.',
  pdfFlowDoubtful: 'Der Text dieser Seite steht möglicherweise nicht in der richtigen Reihenfolge.',
  pdfFlowEmpty: 'Diese Seite ist leer.',
  pdfFlowShowPage: 'Seite im Original anzeigen',
  pdfFlowPicture: 'Bild',
  pdfFlowTable: 'Tabelle',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
