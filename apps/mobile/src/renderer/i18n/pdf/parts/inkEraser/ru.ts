import type { zh } from './zh'

export const ru = {
  pdfInkEraserMode: 'Способ стирания',
  pdfInkEraserModeStroke: 'Штрихи целиком',
  pdfInkEraserModePart: 'Части',
  pdfInkEraserFilter: 'Что стирать',
  pdfInkEraserFilterAll: 'Всё',
  pdfInkEraserFilterPen: 'Только перья',
  pdfInkEraserFilterHighlighter: 'Только маркеры',
  pdfInkEraserMemoSkipped: 'Выделение с заметкой удаляйте касанием',
} as const satisfies Record<keyof typeof zh, string>
