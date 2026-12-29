import type { en } from './en'

export const vi = {
  title: 'Giá trị lặp lại trong các tài liệu',
  titleCount: 'Giá trị lặp lại trong các tài liệu: {count}',
  lead: 'Hãy đưa chúng vào nội dung dùng chung, khi bạn đổi một giá trị, ứng dụng sẽ tìm các chỗ cần thống nhất. Chúng được tìm ngay trên máy này.',
  reading: 'Đang xem qua các tài liệu…',
  none: 'Không còn giá trị nào khác lặp lại trong nhiều tài liệu.',
  take: 'Đưa vào “{name}”',
  name: 'Tên cho {value}',
  used: '{documents} tài liệu, {places} chỗ',
  link: 'Giống “{label}” trong {file}. Hãy liên kết, ứng dụng sẽ báo khi ô đó thay đổi.',
  dismiss: 'Không hiện lại nữa',
  dismissed: '“{name}” sẽ không hiện lại nữa.',
  more: 'Hiện thêm {count}',
  textHint: 'Bạn có thể tự thêm văn bản, chẳng hạn địa điểm.',
  cancel: 'Hủy',
  add: 'Thêm {count} giá trị',
} satisfies Record<keyof typeof en, string>
