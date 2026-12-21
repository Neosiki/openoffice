import type { zh } from './zh'

export const pl = {
  pdfInkEraserMode: 'Sposób gumowania',
  pdfInkEraserModeStroke: 'Całe linie',
  pdfInkEraserModePart: 'Fragmenty',
  pdfInkEraserFilter: 'Co gumować',
  pdfInkEraserFilterAll: 'Wszystko',
  pdfInkEraserFilterPen: 'Tylko pióra',
  pdfInkEraserFilterHighlighter: 'Tylko zakreślacze',
  pdfInkEraserMemoSkipped: 'Aby usunąć zakreślenie z notatką, dotknij go',
} as const satisfies Record<keyof typeof zh, string>
