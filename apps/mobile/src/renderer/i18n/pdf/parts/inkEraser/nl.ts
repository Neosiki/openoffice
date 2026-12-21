import type { zh } from './zh'

export const nl = {
  pdfInkEraserMode: 'Manier van gummen',
  pdfInkEraserModeStroke: 'Hele lijnen',
  pdfInkEraserModePart: 'Delen',
  pdfInkEraserFilter: 'Wat gummen',
  pdfInkEraserFilterAll: 'Alles',
  pdfInkEraserFilterPen: 'Alleen pennen',
  pdfInkEraserFilterHighlighter: 'Alleen markeerstiften',
  pdfInkEraserMemoSkipped: 'Tik op een markering met notitie om die te verwijderen',
} as const satisfies Record<keyof typeof zh, string>
