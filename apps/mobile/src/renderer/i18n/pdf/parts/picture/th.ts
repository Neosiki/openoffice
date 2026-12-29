import type { zh } from './zh'

export const th = {
  pdfPictureTool: 'รูปภาพ',
  pdfPictureCount: 'รูปภาพ: {n}',
  pdfPictureCrop: 'ครอบตัด',
  pdfPictureFailed: 'เปิดรูปภาพนี้ไม่ได้',
} as const satisfies Record<keyof typeof zh, string>
