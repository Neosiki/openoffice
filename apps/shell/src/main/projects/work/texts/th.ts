import type { WorkTexts } from './en'

export const th: WorkTexts = {
  note: {
    started: 'เริ่มเขียนเอกสาร {count} ฉบับแล้ว',
    made: 'สร้าง {name} แล้ว',
    madeAsHwpx: 'สร้าง {name} แล้ว สร้างเป็น .hwp ไม่ได้ จึงเป็น .hwpx',
    asking: 'มี {count} คำถามเกี่ยวกับ {name}',
    stopped: 'เอกสารหยุดแล้ว {count} ฉบับ',
    allMade: 'สร้างเอกสารใหม่ครบแล้ว {count} ฉบับ',
    answerFailed: 'เขียนคำตอบปิดท้ายไม่ได้',
  },
  shell: {
    closingMessage: 'AI ยังเขียนเอกสารอยู่',
    closingDetail:
      'เหลือเอกสารอีก {count} ฉบับ ถ้าปิดตอนนี้ การเขียนจะหยุด และทำต่อได้เมื่อเปิดแอปครั้งถัดไป',
    stopAndClose: 'หยุดแล้วปิด',
    keepWriting: 'เขียนต่อ',
    notifyAsking: 'มีคำถามเกี่ยวกับ {name}',
    notifyStopped: 'หยุดแล้ว: {names}',
    notifyFinished: 'สร้างเอกสารใหม่ครบแล้ว: {names}',
    moreNames: '{names} และอีก {count} ฉบับ',
  },
}
