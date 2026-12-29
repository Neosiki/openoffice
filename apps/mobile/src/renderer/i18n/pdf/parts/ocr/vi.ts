import type { zh } from './zh'

export const vi = {
  pdfOcrOffer: 'Có trang được quét',
  pdfOcrStart: 'Nhận dạng chữ',
  pdfOcrPreparing: 'Đang tìm các trang cần đọc…',
  pdfOcrReading: 'Đang đọc chữ… (trang {page}/{total})',
  pdfOcrStop: 'Dừng',
  pdfOcrStopped: 'Đã dừng sau khi đọc {done}/{total} trang',
  pdfOcrResume: 'Đọc tiếp',
  pdfOcrRetry: 'Thử lại',
  pdfOcrProtected:
    'Không nhận dạng chữ trên trang quét trong tài liệu có mật khẩu. Bạn có thể làm việc này trong bản sao đã mở khóa bằng “{tool}” ở công cụ PDF.',
  pdfOcrClose: 'Đóng thông báo',
  pdfOcrMenu: 'Nhận dạng chữ trên trang quét',
  pdfOcrDone: 'Đã đọc hết chữ. Bây giờ bạn có thể tìm và sao chép.',
  pdfOcrDoneFailed: 'Đã đọc chữ, nhưng có trang không đọc được: {pages}',
  pdfOcrNoText: 'Không tìm thấy chữ trên các trang quét.',
  pdfOcrAllText: 'Không còn trang nào cần nhận dạng.',
  pdfOcrNotSaved: 'Đã lưu tài liệu, nhưng không thể thêm chữ đã nhận dạng vào tệp.',
  pdfOcrGettingModel: 'Đang chuẩn bị mô hình nhận dạng chữ (chỉ cần một lần)…',
} as const satisfies Record<keyof typeof zh, string>
