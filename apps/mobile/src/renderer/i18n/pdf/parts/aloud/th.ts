import type { zh } from './zh'

export const th = {
  pdfAloudMenu: 'อ่านออกเสียง',
  pdfAloudPrevious: 'ประโยคก่อนหน้า',
  pdfAloudNext: 'ประโยคถัดไป',
  pdfAloudPlay: 'อ่าน',
  pdfAloudPause: 'หยุดชั่วคราว',
  pdfAloudVoice: 'เสียง',
  pdfAloudVoiceNumber: 'เสียง{language} {n}',
  pdfAloudClose: 'ปิดการอ่านออกเสียง',
  pdfAloudNoText: 'ไม่มีข้อความให้อ่าน',
  pdfAloudNoVoice:
    'ไม่มีเสียง{language}สำหรับอ่าน โปรดดาวน์โหลดในการตั้งค่าโทรศัพท์ที่การอ่านออกเสียงข้อความ',
  pdfAloudNoEngine: 'โทรศัพท์นี้ไม่มีระบบอ่านออกเสียงข้อความ โปรดตรวจสอบการตั้งค่าโทรศัพท์',
  pdfAloudRecording: 'อ่านออกเสียงขณะบันทึกเสียงไม่ได้',
  pdfAloudFailed: 'อ่านออกเสียงไม่สำเร็จ โปรดลองอีกครั้ง',
} as const satisfies Record<keyof typeof zh, string>
