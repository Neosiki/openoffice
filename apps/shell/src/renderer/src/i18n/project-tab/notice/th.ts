import type { en } from './en'

export const th = {
  changed: 'คุณเปลี่ยน “{name}” เป็น {value}',
  changedMore: 'คุณเปลี่ยน “{name}” เป็น {value} และอีก {count} ค่า',
  left: 'ใน “{project}” เอกสารอื่น {documents} ฉบับยังมีเนื้อหาเก่าอยู่ {places} จุด',
  linkDiffers: 'ค่านี้ไม่ตรงกับ “{label}” ใน {file}',
  linkDiffersFile: 'ค่านี้ไม่ตรงกับใน {file}',
  align: 'ดูจุดที่ต้องปรับ',
  keep: 'เฉพาะในเอกสารนี้',
  openFile: 'เปิด {file}',
  close: 'ปิด',
  line: 'เนื้อหาที่ใช้ร่วมกันที่เปลี่ยนในเอกสารนี้',
  reach: 'กด {key} เพื่อไปที่ข้อความนี้',
} satisfies Record<keyof typeof en, string>
