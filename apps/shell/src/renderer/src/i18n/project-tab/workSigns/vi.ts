import type { en } from './en'

export const vi = {
  tabMark: 'Có mục cần xem',

  homeAsking: '{count} câu hỏi',
  homeStopped: '{count} đã dừng',
  homeMade: '{count} tài liệu mới',
  homeWriting: 'Đang viết {count}',
} satisfies Record<keyof typeof en, string>
