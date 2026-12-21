import type { zh } from './zh'

export const ms = {
  pdfInkEraserMode: 'Cara memadam',
  pdfInkEraserModeStroke: 'Lakaran penuh',
  pdfInkEraserModePart: 'Sebahagian',
  pdfInkEraserFilter: 'Apa yang dipadam',
  pdfInkEraserFilterAll: 'Semua',
  pdfInkEraserFilterPen: 'Pen sahaja',
  pdfInkEraserFilterHighlighter: 'Penyerlah sahaja',
  pdfInkEraserMemoSkipped: 'Ketik serlahan bernota untuk memadamnya',
} as const satisfies Record<keyof typeof zh, string>
