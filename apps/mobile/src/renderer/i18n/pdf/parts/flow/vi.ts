import type { zh } from './zh'

export const vi = {
  pdfFlowScanned: 'Trang này là ảnh quét, không có văn bản.',
  pdfFlowUnreadable: 'Không thể đọc đúng văn bản của trang này.',
  pdfFlowDoubtful: 'Văn bản trên trang này có thể sai thứ tự.',
  pdfFlowEmpty: 'Trang này trống.',
  pdfFlowShowPage: 'Xem trang gốc',
  pdfFlowPicture: 'Hình ảnh',
  pdfFlowTable: 'Bảng',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
