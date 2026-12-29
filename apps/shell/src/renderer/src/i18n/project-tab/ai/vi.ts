import type { en } from './en'

export const vi = {
  title: 'Trò chuyện của dự án',
  open: 'Mở phần trò chuyện của dự án',
  collapse: 'Thu gọn phần trò chuyện của dự án',
  folderGone:
    'Không tìm thấy thư mục dự án nên chưa gửi gì. Nếu bạn đã di chuyển thư mục, hãy chọn vị trí mới trong Cài đặt.',
} satisfies Record<keyof typeof en, string>
