import type { zh } from './zh'

export const fr = {
  pdfInkEraserMode: 'Mode de gomme',
  pdfInkEraserModeStroke: 'Traits entiers',
  pdfInkEraserModePart: 'Parties',
  pdfInkEraserFilter: 'À effacer',
  pdfInkEraserFilterAll: 'Tout',
  pdfInkEraserFilterPen: 'Stylos seulement',
  pdfInkEraserFilterHighlighter: 'Surligneurs seulement',
  pdfInkEraserMemoSkipped: 'Touchez un surlignage avec note pour le supprimer',
} as const satisfies Record<keyof typeof zh, string>
