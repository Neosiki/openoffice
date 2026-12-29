import type { en } from './en'

export const vi = {
  title: 'Cài đặt',
  general: 'Chung',
  folder: 'Thư mục',
  switches: 'Những gì AI đọc và ghi nhớ',
  gone: 'Dự án này không còn trong danh sách. Bạn có thể thêm lại thư mục của nó ở Trang chủ, mục Dự án.',
  list: 'Danh sách dự án',

  homeOld: '{count} chỗ cũ',
  homeToConfirm: '{count} tài liệu cần kiểm tra',
} satisfies Record<keyof typeof en, string>
