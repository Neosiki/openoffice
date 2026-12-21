import type { zh } from './zh'

export const de = {
  pdfInkEraserMode: 'Radiermodus',
  pdfInkEraserModeStroke: 'Ganze Striche',
  pdfInkEraserModePart: 'Teile',
  pdfInkEraserFilter: 'Was radieren',
  pdfInkEraserFilterAll: 'Alles',
  pdfInkEraserFilterPen: 'Nur Stifte',
  pdfInkEraserFilterHighlighter: 'Nur Textmarker',
  pdfInkEraserMemoSkipped: 'Markierungen mit Notiz zum Löschen antippen',
} as const satisfies Record<keyof typeof zh, string>
