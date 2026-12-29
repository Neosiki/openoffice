import type { zh } from './zh'

export const th = {
  pdfOcrOffer: 'มีหน้าที่สแกนมา',
  pdfOcrStart: 'จดจำข้อความ',
  pdfOcrPreparing: 'กำลังหาหน้าที่ต้องอ่าน…',
  pdfOcrReading: 'กำลังอ่านข้อความ… (หน้า {page}/{total})',
  pdfOcrStop: 'หยุด',
  pdfOcrStopped: 'หยุดหลังจากอ่านแล้ว {done} จาก {total} หน้า',
  pdfOcrResume: 'อ่านต่อ',
  pdfOcrRetry: 'ลองอีกครั้ง',
  pdfOcrProtected:
    'เอกสารที่มีรหัสผ่านจะไม่จดจำข้อความในหน้าที่สแกน แต่ทำได้ในสำเนาที่ปลดล็อกด้วย “{tool}” ในเครื่องมือ PDF',
  pdfOcrClose: 'ปิดการแจ้งเตือน',
  pdfOcrMenu: 'จดจำข้อความในหน้าที่สแกน',
  pdfOcrDone: 'อ่านข้อความครบแล้ว ค้นหาและคัดลอกได้เลย',
  pdfOcrDoneFailed: 'อ่านข้อความแล้ว แต่มีบางหน้าที่อ่านไม่ได้: {pages}',
  pdfOcrNoText: 'ไม่พบข้อความในหน้าที่สแกน',
  pdfOcrAllText: 'ไม่มีหน้าที่ต้องจดจำเพิ่มแล้ว',
  pdfOcrNotSaved: 'บันทึกเอกสารแล้ว แต่ใส่ข้อความที่จดจำได้ลงในไฟล์ไม่ได้',
  pdfOcrGettingModel: 'กำลังเตรียมโมเดลจดจำข้อความ (เฉพาะครั้งแรก)…',
} as const satisfies Record<keyof typeof zh, string>
