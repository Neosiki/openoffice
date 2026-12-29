import type { en } from './en'

export const vi = {
  title: 'Đổi nội dung dùng chung',
  lead: 'Chỉ những mục được đánh dấu mới thay đổi. Tài liệu vẫn giữ nguyên cho đến khi bạn thống nhất.',
  isNew: 'Mới:',
  becomes: 'thành',
  from: 'AI đọc được trong {file}',
  changedSince: 'Giá trị hiện tại đã đổi sau khi có đề xuất này.',
  goneSince: 'Mục này đã bị bỏ khỏi nội dung dùng chung sau khi có đề xuất. Nó sẽ được thêm lại.',
  apply: 'Đổi và xem chỗ cần thống nhất',
  add: 'Thêm vào nội dung dùng chung',
  dismiss: 'Bỏ qua',

  applied: 'Đã áp dụng',
  dismissed: 'Đã bỏ qua',
  leftOut: 'Không áp dụng',
  tickedOnly: 'Chỉ những mục được đánh dấu đã được áp dụng.',
  unknown: 'Chỉ xem được đề xuất này trên máy đã tạo ra nó.',
} satisfies Record<keyof typeof en, string>
