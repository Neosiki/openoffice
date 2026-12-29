import type { zh } from './zh'

export const th = {
  pdfWordsTurn: 'แปลงเป็นข้อความ',
  pdfWordsToText: 'เป็นข้อความ',
  pdfWordsCorrect: 'แก้ตัวอักษรที่ผิดได้ที่นี่',
  pdfWordsNothing: 'อ่านตัวอักษรไม่ได้ คุณพิมพ์เองได้',
  pdfWordsBox: 'แปลงเป็นกล่องข้อความ',
  pdfWordsCopy: 'คัดลอกเฉพาะข้อความ',
  pdfWordsCopied: 'คัดลอกข้อความแล้ว',
  pdfWordsCopyFailed: 'คัดลอกข้อความไม่ได้',
  pdfWordsReading: 'กำลังอ่านลายมือ',
  pdfWordsReadFailed: 'อ่านลายมือไม่ได้ โปรดลองอีกครั้ง',
  pdfWordsTitle: 'การรู้จำลายมือ',
  pdfWordsAbout:
    'หากต้องการแปลงลายมือเป็นข้อความหรือค้นหาลายมือ ต้องดาวน์โหลดข้อมูลการรู้จำ (ประมาณ 20MB) หนึ่งครั้ง หลังจากนั้นใช้ได้โดยไม่ต้องต่ออินเทอร์เน็ต',
  pdfWordsStays: 'ลายมือที่เขียนจะอ่านในอุปกรณ์นี้เท่านั้น ไม่ส่งออกไปภายนอก',
  pdfWordsMlKit:
    'บน Android นั้น Google ML Kit จะส่งข้อมูลการใช้งาน เช่น ข้อมูลอุปกรณ์ เวอร์ชันแอป และรหัสข้อผิดพลาด ไปยัง Google',
  pdfWordsWifi: 'ดาวน์โหลดผ่าน Wi‑Fi เท่านั้น',
  pdfWordsGet: 'ดาวน์โหลด',
  pdfWordsGetting: 'กำลังดาวน์โหลดข้อมูลการรู้จำ',
  pdfWordsGettingOn: 'ปิดหน้าต่างนี้แล้วก็ยังดาวน์โหลดต่อ',
  pdfWordsReady: 'ดาวน์โหลดข้อมูลการรู้จำลายมือแล้ว',
  pdfWordsOffline: 'ไม่ได้เชื่อมต่ออินเทอร์เน็ต โปรดเชื่อมต่อแล้วดาวน์โหลดอีกครั้ง',
  pdfWordsNoWifi:
    'ไม่ได้เชื่อมต่อ Wi‑Fi โปรดเชื่อมต่อ Wi‑Fi หรือปิดสวิตช์ด้านบน แล้วดาวน์โหลดอีกครั้ง',
  pdfWordsNoSpace: 'พื้นที่จัดเก็บไม่พอ โปรดเพิ่มพื้นที่ว่างแล้วดาวน์โหลดอีกครั้ง',
  pdfWordsNotHere: 'อุปกรณ์นี้อ่านลายมือไม่ได้',
  pdfWordsFailed: 'ดาวน์โหลดข้อมูลการรู้จำไม่ได้ โปรดลองอีกครั้งในอีกสักครู่',
  pdfWordsFind: 'ค้นหาลายมือด้วย',
  pdfWordsFindClose: 'ไม่ต้องแนะนำให้ค้นหาลายมือ',
  pdfWordsHit: 'ลายมือ',
} as const satisfies Record<keyof typeof zh, string>
