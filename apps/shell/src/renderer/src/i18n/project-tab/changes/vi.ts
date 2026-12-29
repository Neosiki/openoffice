import type { en } from './en'

export const vi = {
  title: 'Các chỗ đã đổi trong {name}',
  titleCount: 'Các chỗ đã đổi trong {name}: {count}',
  lead: 'Ứng dụng giữ một bản sao trước mỗi lần thống nhất, nên bạn có thể quay lại cả sau khi đóng tài liệu. Nút “Đã kiểm tra xong” sẽ xóa các bản sao. Sau 30 ngày, chúng cũng sẽ bị xóa.',
  reading: 'Đang đọc các chỗ đã đổi…',
  none: 'Không có chỗ đã đổi nào cần kiểm tra.',
  changedTo: 'đã đổi thành',

  revertNote: 'Giá trị trong nội dung dùng chung vẫn giữ nguyên.',
  openNote:
    'Tài liệu này đang mở. Tài liệu sẽ được mở lại, nên lịch sử hoàn tác và nội dung bạn đang gõ trong bảng AI sẽ mất.',
  openNoteNoAi: 'Tài liệu này đang mở. Tài liệu sẽ được mở lại, nên lịch sử hoàn tác sẽ mất.',
  revert: 'Quay lại như trước',
  ask: 'Những gì sửa sau đó cũng sẽ mất.',
  askNo: 'Hủy',
  reverted: 'Tài liệu đã trở lại như trước khi thống nhất.',
  revertedAt: 'Đã quay lại: {when}.',
  undo: 'Thống nhất lại',
  undone: 'Tài liệu đã được thống nhất trở lại.',
  stuck: 'Tệp đã đổi, nhưng thẻ đang mở vẫn hiện văn bản cũ. Hãy đóng rồi mở lại.',

  gone: 'Không tìm thấy tệp. Có thể tệp đã được đổi tên. Bạn có thể lưu bản sao trước lần thống nhất cuối.',
  exportCopy: 'Lưu bản sao dưới dạng…',
  exportFailed: 'Không lưu được vào đó. Hãy chọn tên khác, không trùng với tệp đang mở.',

  notReverted: 'Không quay lại được.',
  notUndone: 'Không thống nhất lại được.',
  whyPassword: 'Tài liệu có mật khẩu nên không quay lại được.',
  whyNoCopy: 'Không đọc hoặc không tạo được bản sao.',
  whyChangedSince: 'Tài liệu đã được lưu trong lúc đó. Hãy xem rồi thử lại.',
  nothing: 'Không còn gì để quay lại.',

  confirm: 'Đã kiểm tra xong',
} satisfies Record<keyof typeof en, string>
