import type { en } from './en'

export const th = {
  title: 'การตั้งค่า',
  general: 'ทั่วไป',
  folder: 'โฟลเดอร์',
  switches: 'สิ่งที่ AI อ่านและจดจำ',
  gone: 'โปรเจกต์นี้ไม่อยู่ในรายการแล้ว เพิ่มโฟลเดอร์ของโปรเจกต์ได้อีกครั้งที่หน้าแรก ใน “โปรเจกต์”',
  list: 'รายการโปรเจกต์',

  homeOld: 'เนื้อหาเก่า {count} จุด',
  homeToConfirm: 'เอกสารที่ต้องตรวจ {count} ฉบับ',
} satisfies Record<keyof typeof en, string>
