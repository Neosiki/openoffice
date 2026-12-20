import type { zh } from './zh'

export const th = {
  speaker: 'ผู้พูด {n}',
  minutes: '{minutes} นาที',
  seconds: '{seconds} วินาที',
  items: 'เครื่องหมายและบันทึกช่วยจำ',
  mark: 'เครื่องหมาย',
  missing: 'ขาดไป {length}',
  missingWhy: 'ขาดไป {length} ({why})',
  append: 'อัดต่อภายหลัง',
  pause: 'หยุดชั่วคราว',
  call: 'สายโทรศัพท์',
  microphone: 'ไม่มีไมโครโฟน',
  sleep: 'คอมพิวเตอร์สลีป',
  recorder: 'การอัดเสียงผิดพลาด',
  system: 'ระบบ',
  memo: 'บันทึกช่วยจำ',
} satisfies Record<keyof typeof zh, string>
