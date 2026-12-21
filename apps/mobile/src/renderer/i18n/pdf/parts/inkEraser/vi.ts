import type { zh } from './zh'

export const vi = {
  pdfInkEraserMode: 'Cách tẩy',
  pdfInkEraserModeStroke: 'Cả nét',
  pdfInkEraserModePart: 'Một phần',
  pdfInkEraserFilter: 'Thứ cần tẩy',
  pdfInkEraserFilterAll: 'Tất cả',
  pdfInkEraserFilterPen: 'Chỉ bút',
  pdfInkEraserFilterHighlighter: 'Chỉ bút đánh dấu',
  pdfInkEraserMemoSkipped: 'Chạm vào đánh dấu có ghi chú để xóa',
} as const satisfies Record<keyof typeof zh, string>
