import type { zh } from './zh'

export const cs = {
  pdfInkEraserMode: 'Způsob mazání',
  pdfInkEraserModeStroke: 'Celé tahy',
  pdfInkEraserModePart: 'Části',
  pdfInkEraserFilter: 'Co mazat',
  pdfInkEraserFilterAll: 'Vše',
  pdfInkEraserFilterPen: 'Jen pera',
  pdfInkEraserFilterHighlighter: 'Jen zvýrazňovače',
  pdfInkEraserMemoSkipped: 'Zvýraznění s poznámkou smažete klepnutím na něj',
} as const satisfies Record<keyof typeof zh, string>
