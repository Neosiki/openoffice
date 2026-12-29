import type { en } from './en'

export const vi = {
  changed: 'Bạn đã đổi “{name}” thành {value}.',
  changedMore: 'Bạn đã đổi “{name}” thành {value} và {count} giá trị khác.',
  left: 'Trong “{project}”, {documents} tài liệu khác vẫn còn nội dung cũ ở {places} chỗ.',
  linkDiffers: 'Khác với “{label}” trong {file}.',
  linkDiffersFile: 'Khác với nội dung trong {file}.',
  align: 'Xem chỗ cần thống nhất',
  keep: 'Chỉ trong tài liệu này',
  openFile: 'Mở {file}',
  close: 'Đóng',
  line: 'Nội dung dùng chung đã đổi trong tài liệu này',
  reach: 'Nhấn {key} để đến thông báo này.',
} satisfies Record<keyof typeof en, string>
