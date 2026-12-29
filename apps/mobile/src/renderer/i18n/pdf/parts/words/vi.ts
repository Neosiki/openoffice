import type { zh } from './zh'

export const vi = {
  pdfWordsTurn: 'Chuyển thành văn bản',
  pdfWordsToText: 'Thành chữ',
  pdfWordsCorrect: 'Bạn có thể sửa chữ sai ở đây.',
  pdfWordsNothing: 'Không đọc được chữ. Bạn có thể tự nhập.',
  pdfWordsBox: 'Chuyển thành hộp văn bản',
  pdfWordsCopy: 'Chỉ sao chép văn bản',
  pdfWordsCopied: 'Đã sao chép văn bản',
  pdfWordsCopyFailed: 'Không sao chép được văn bản',
  pdfWordsReading: 'Đang đọc chữ viết tay',
  pdfWordsReadFailed: 'Không đọc được chữ viết tay. Hãy thử lại.',
  pdfWordsTitle: 'Nhận dạng chữ viết tay',
  pdfWordsAbout:
    'Để chuyển chữ viết tay thành văn bản hoặc tìm kiếm, cần tải dữ liệu nhận dạng (khoảng 20MB) một lần. Sau đó dùng được khi không có internet.',
  pdfWordsStays: 'Chữ bạn viết chỉ được đọc trên thiết bị này và không gửi ra ngoài.',
  pdfWordsMlKit:
    'Trên Android, Google ML Kit gửi cho Google các số liệu sử dụng như thông tin thiết bị, phiên bản ứng dụng và mã lỗi.',
  pdfWordsWifi: 'Chỉ tải qua Wi‑Fi',
  pdfWordsGet: 'Tải xuống',
  pdfWordsGetting: 'Đang tải dữ liệu nhận dạng',
  pdfWordsGettingOn: 'Vẫn tiếp tục tải khi bạn đóng cửa sổ này.',
  pdfWordsReady: 'Đã tải dữ liệu nhận dạng chữ viết tay',
  pdfWordsOffline: 'Không có kết nối internet. Hãy kết nối rồi tải lại.',
  pdfWordsNoWifi: 'Không có Wi‑Fi. Hãy kết nối Wi‑Fi hoặc tắt công tắc ở trên rồi tải lại.',
  pdfWordsNoSpace: 'Không đủ dung lượng. Hãy giải phóng bộ nhớ rồi tải lại.',
  pdfWordsNotHere: 'Thiết bị này không đọc được chữ viết tay.',
  pdfWordsFailed: 'Không tải được dữ liệu nhận dạng. Hãy thử lại sau giây lát.',
  pdfWordsFind: 'Tìm cả chữ viết tay',
  pdfWordsFindClose: 'Không gợi ý tìm chữ viết tay',
  pdfWordsHit: 'Chữ viết tay',
} as const satisfies Record<keyof typeof zh, string>
