import type { zh } from './zh'

export const th = {
  pdfFlowScanned: 'หน้านี้เป็นภาพสแกน ไม่มีข้อความ',
  pdfFlowUnreadable: 'อ่านข้อความในหน้านี้ได้ไม่ถูกต้อง',
  pdfFlowDoubtful: 'ลำดับข้อความในหน้านี้อาจไม่ตรงกับต้นฉบับ',
  pdfFlowEmpty: 'หน้านี้ว่างเปล่า',
  pdfFlowShowPage: 'ดูหน้านี้ตามต้นฉบับ',
  pdfFlowPicture: 'รูปภาพ',
  pdfFlowTable: 'ตาราง',
  pdfFlowLetter: 'ก',
} as const satisfies Record<keyof typeof zh, string>
