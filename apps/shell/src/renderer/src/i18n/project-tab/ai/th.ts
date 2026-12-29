import type { en } from './en'

export const th = {
  title: 'แชตของโปรเจกต์',
  open: 'ขยายแชตของโปรเจกต์',
  collapse: 'ย่อแชตของโปรเจกต์',
  folderGone:
    'ไม่พบโฟลเดอร์ของโปรเจกต์ จึงไม่ได้ส่งอะไร ถ้าย้ายโฟลเดอร์ไปแล้ว โปรดเลือกตำแหน่งใหม่ในการตั้งค่า',
} satisfies Record<keyof typeof en, string>
