import type { zh } from './zh'

export const vi = {
  speaker: 'Người nói {n}',
  minutes: '{minutes} phút',
  seconds: '{seconds} giây',
  items: 'Dấu và ghi nhớ',
  mark: 'Dấu',
  missing: 'thiếu {length}',
  missingWhy: 'thiếu {length} ({why})',
  append: 'ghi nối sau',
  pause: 'tạm dừng',
  call: 'cuộc gọi',
  microphone: 'không có micrô',
  sleep: 'máy tính ngủ',
  recorder: 'lỗi ghi âm',
  system: 'hệ thống',
  memo: 'Ghi nhớ',
} satisfies Record<keyof typeof zh, string>
