import type { zh } from './zh'

export const vi = {
  scanHomeActionDocument: 'Tài liệu',
  scanHomeActionBook: 'Sách',
  scanHomeActionPhotos: 'Nhập từ ảnh',
  scanHomeDraftsHeading: 'Bản quét đang làm',
  scanHomeDraftPages: '{n} trang',
  scanHomeDraftExported: 'Đã xuất',
  scanHomeDraftMenu: 'Menu cho {name}',
  scanHomeDraftDelete: 'Xóa',
  scanHomeDraftDeleteConfirm: 'Xóa vĩnh viễn "{name}"? Thao tác này không thể hoàn tác.',
  scanHomeDraftDeletedToast: 'Đã xóa bộ quét.',
  scanHomeEmptyTitle: 'Chưa có bản quét đang làm.',
  scanHomeEmptyBody:
    'Bắt đầu quét tài liệu hoặc nhập ảnh ở trên, tiến trình của bạn sẽ được lưu tại đây.',
  scanHomeMlKitDeclinedHint:
    'Đã từ chối thông báo trình quét Google: Tài liệu sẽ nhập ảnh và nhận dạng chữ đã tắt.',
  scanStorageTitle: 'Bản quét đang làm',
  scanStorageSummary: '{count} bộ · {size}',
  scanStorageDeleteAll: 'Xóa tất cả',
  scanStorageDeleteAllAria: 'Xóa tất cả bản quét đang làm',
  scanStorageDeleteAllTitle: 'Xóa tất cả bản quét đang làm?',
  scanStorageDeleteAllBody:
    'Sẽ xóa vĩnh viễn {count} bộ quét đã lưu ({size}). Thao tác này không thể hoàn tác.',
  scanShortcutDisabledToast: 'Hãy bật Công cụ PDF trong Cài đặt để sử dụng Quét tài liệu.',
} as const satisfies Record<keyof typeof zh, string>
