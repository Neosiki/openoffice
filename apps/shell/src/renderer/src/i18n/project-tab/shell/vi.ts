import type { en } from './en'

export const vi = {
  settings: 'Cài đặt',
  back: 'Quay lại danh sách tài liệu',
  readFailed: 'Không đọc được dự án này.',
  tryAgain: 'Thử lại',
  newer:
    'Nội dung dùng chung này do phiên bản GenOffice mới hơn viết. Ở đây bạn chỉ có thể xem. Muốn thay đổi, hãy cập nhật ứng dụng.',
  unwritable:
    'Không thể ghi vào thư mục này nên không thay đổi được nội dung dùng chung và danh sách tài liệu.',
  failedMissing: 'Không thực hiện được: mục đó không còn nữa.',
  failedUnwritable: 'Chưa lưu: không thể ghi vào thư mục này.',
  failedNewer: 'Chưa lưu: nội dung dùng chung do phiên bản GenOffice mới hơn viết.',
  failedFull: 'Không còn chỗ cho nội dung dùng chung. Hãy bỏ bớt trước.',
  failed: 'Không thực hiện được. Hãy thử lại.',
} satisfies Record<keyof typeof en, string>
