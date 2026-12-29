import type { zh } from './zh'

export const vi = {
  scanPaperLabel: 'Khổ giấy',
  scanPaperImageSize: 'Theo kích thước ảnh',
  scanQualityLabel: 'Chất lượng',
  scanQualityOriginal: 'Gốc',
  scanQualityBalanced: 'Cân bằng',
  scanQualityCompact: 'Nhỏ gọn',
  scanRecentNamesLabel: 'Tên gần đây',
  scanCopyAllText: 'Sao chép toàn bộ chữ',
  scanCopiedTextToast: 'Đã sao chép chữ từ tất cả các trang.',
  scanAskAi: 'Hỏi AI',
  scanDeleteAfterExportConfirm: 'Đã xuất xong. Xóa bộ quét này?',
  scanDeleteAfterExportDelete: 'Xóa',
  scanDeleteAfterExportKeep: 'Giữ lại',
  scanErrStorageFull: 'Không đủ dung lượng lưu trữ. Bộ quét của bạn vẫn được giữ nguyên.',
  scanErrCopyFailed: 'Không thể sao chép chữ.',
  scanMakeFile: 'Tạo tệp',
  scanSizeAbout: 'Khoảng {size}',
  scanResultKeep: 'Chưa lưu. Hãy lưu hoặc chia sẻ để giữ tệp.',
  scanOcrModelLoading:
    'Đang tải mô hình nhận dạng văn bản. Hãy giữ kết nối mạng và thử lại sau giây lát.',
} as const satisfies Record<keyof typeof zh, string>
