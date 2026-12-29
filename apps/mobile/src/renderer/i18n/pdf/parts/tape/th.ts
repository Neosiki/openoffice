import type { zh } from './zh'

export const th = {
  pdfTapeTool: 'เทป',
  pdfTapeHint: 'ลากทับข้อความเพื่อปิดไว้',
  pdfTapeShowAll: 'แสดงทั้งหมด',
  pdfTapeCoverAll: 'ปิดอีกครั้ง',
  pdfTapeRemoveAll: 'ลอกออกทั้งหมด',
  pdfTapeRemoved: 'ลอกเทปแล้ว {n} แถบ',
  pdfTapeStrip: 'เทป {n}',
  pdfTapeCount: 'เทป: {n}',
} as const satisfies Record<keyof typeof zh, string>
