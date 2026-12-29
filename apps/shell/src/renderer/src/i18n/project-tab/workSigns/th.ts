import type { en } from './en'

export const th = {
  tabMark: 'มีรายการที่ต้องดู',

  homeAsking: '{count} คำถาม',
  homeStopped: 'หยุดแล้ว {count} ฉบับ',
  homeMade: 'เอกสารใหม่ {count} ฉบับ',
  homeWriting: 'กำลังเขียน {count} ฉบับ',
} satisfies Record<keyof typeof en, string>
