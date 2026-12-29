import type { zh } from './zh'

export const vi = {
  pdfRecordTool: 'Ghi âm',
  pdfRecordHint: 'Chữ bạn viết được lưu kèm thời điểm',
  pdfRecordPause: 'Tạm dừng',
  pdfRecordFinish: 'Kết thúc',
  pdfRecordBusy: 'Đang ghi âm một ghi chú giọng nói. Hãy kết thúc bản ghi đó trước.',
  pdfRecordAdded: 'Đã đưa bản ghi vào tài liệu · {time}, {size}',
  pdfRecordFailed:
    'Không đưa được bản ghi vào tài liệu. Bản ghi vẫn nằm trong “Bản ghi chưa lưu” ở màn hình chính.',
  pdfRecordListen: 'Nghe bản ghi',
  pdfRecordList: 'Danh sách bản ghi',
  pdfRecordMore: 'Thêm cho {name}',
  pdfRecordDeleted: 'Đã xóa bản ghi. Khi bạn lưu, âm thanh cũng bị xóa khỏi tệp.',
} as const satisfies Record<keyof typeof zh, string>
