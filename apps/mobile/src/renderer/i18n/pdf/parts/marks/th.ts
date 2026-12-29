import type { zh } from './zh'

export const th = {
  pdfMarksTitle: 'สารบัญและบุ๊กมาร์ก',
  pdfMarksPages: 'หน้า',
  pdfMarksContents: 'สารบัญ',
  pdfMarksBookmarks: 'บุ๊กมาร์ก',
  pdfMarksToggle: 'บุ๊กมาร์กหน้านี้',
  pdfMarksAdd: 'เพิ่มบุ๊กมาร์กที่หน้านี้',
  pdfMarksNone: 'ยังไม่มีบุ๊กมาร์ก',
  pdfMarksReading: 'กำลังอ่านบุ๊กมาร์ก…',
  pdfMarksReadFailed: 'อ่านบุ๊กมาร์กของไฟล์นี้ไม่ได้',
  pdfMarksName: 'ชื่อ',
  pdfMarksMore: 'ตัวเลือกเพิ่มเติมของ {title}',
  pdfMarksEdit: 'แก้ไขสารบัญ',
  pdfMarksAddHere: 'เพิ่มหน้านี้ลงในสารบัญ',
  pdfMarksPointHere: 'ให้ชี้มาที่หน้านี้',
  pdfMarksDeeper: 'เลื่อนเข้าหนึ่งระดับ',
  pdfMarksHigher: 'เลื่อนออกหนึ่งระดับ',
  pdfMarksInsertBelow: 'แทรกด้านล่าง',
  pdfMarksMove: 'ย้าย {title}',
  pdfMarksFixed: 'แก้ไขสารบัญนี้ไม่ได้ เพราะบางรายการเปิดที่อยู่เว็บหรือทำอย่างอื่น',
} as const satisfies Record<keyof typeof zh, string>
