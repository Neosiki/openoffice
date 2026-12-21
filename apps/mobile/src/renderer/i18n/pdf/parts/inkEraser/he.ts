import type { zh } from './zh'

export const he = {
  pdfInkEraserMode: 'אופן המחיקה',
  pdfInkEraserModeStroke: 'קווים שלמים',
  pdfInkEraserModePart: 'חלקים',
  pdfInkEraserFilter: 'מה למחוק',
  pdfInkEraserFilterAll: 'הכול',
  pdfInkEraserFilterPen: 'עטים בלבד',
  pdfInkEraserFilterHighlighter: 'מרקרים בלבד',
  pdfInkEraserMemoSkipped: 'כדי למחוק סימון עם הערה, הקישו עליו',
} as const satisfies Record<keyof typeof zh, string>
