import type { zh } from './zh'

export const es = {
  pdfInkEraserMode: 'Modo de borrado',
  pdfInkEraserModeStroke: 'Trazos enteros',
  pdfInkEraserModePart: 'Partes',
  pdfInkEraserFilter: 'Qué borrar',
  pdfInkEraserFilterAll: 'Todo',
  pdfInkEraserFilterPen: 'Solo bolígrafos',
  pdfInkEraserFilterHighlighter: 'Solo resaltadores',
  pdfInkEraserMemoSkipped: 'Toca un resaltado con nota para eliminarlo',
} as const satisfies Record<keyof typeof zh, string>
