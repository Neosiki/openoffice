import type { zh } from './zh'

export const th = {
  pdfRecordTool: 'อัดเสียง',
  pdfRecordHint: 'ลายมือที่เขียนจะเก็บเวลาไว้ด้วย',
  pdfRecordPause: 'หยุดชั่วคราว',
  pdfRecordFinish: 'จบ',
  pdfRecordBusy: 'กำลังอัดเสียงในบันทึกเสียงอยู่ โปรดจบการอัดนั้นก่อน',
  pdfRecordAdded: 'ใส่เสียงที่อัดลงในเอกสารแล้ว · {time}, {size}',
  pdfRecordFailed:
    'ใส่เสียงที่อัดลงในเอกสารไม่ได้ เสียงยังอยู่ใน “เสียงที่ยังไม่ได้บันทึก” ที่หน้าแรก',
  pdfRecordListen: 'ฟังเสียงที่อัด',
  pdfRecordList: 'รายการเสียงที่อัด',
  pdfRecordMore: 'เพิ่มเติมสำหรับ {name}',
  pdfRecordDeleted: 'ลบเสียงที่อัดแล้ว เมื่อบันทึก เสียงจะหายไปจากไฟล์ด้วย',
} as const satisfies Record<keyof typeof zh, string>
