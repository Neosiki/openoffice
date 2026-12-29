import type { zh } from './zh'

export const vi = {
  scanBookTabSource: 'Sách',
  scanBookKindLabel: 'Kiểu xử lý',
  scanBookKindDocument: 'Tài liệu',
  scanBookKindBook: 'Sách',
  scanBookLayoutLabel: 'Bố cục trang',
  scanBookLayoutSingle: 'Một trang',
  scanBookLayoutSpread: 'Hai trang',
  scanBookOrderLabel: 'Thứ tự hai trang',
  scanBookOrderLeftFirst: 'Trái trước',
  scanBookOrderRightFirst: 'Phải trước',
  scanBookFingerTitle: 'Xóa ngón tay',
  scanBookFingerHint: 'Xóa ngón tay giữ gần mép trang.',
  scanBookSplitHandleTop: 'Tay cầm trên của đường chia',
  scanBookSplitHandleCenter: 'Tay cầm giữa của đường chia',
  scanBookSplitHandleBottom: 'Tay cầm dưới của đường chia',
  scanBookErrPermissionDenied:
    'Cần quyền truy cập máy ảnh. Vui lòng cấp quyền trong cài đặt thiết bị.',
  scanBookScope: 'Áp dụng cho trang {a} và {b}, đều lấy từ ảnh này.',
  scanBookApply: 'Áp dụng',
  scanSplitCenter: 'Đưa đường về giữa',
} as const satisfies Record<keyof typeof zh, string>
