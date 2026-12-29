import type { zh } from './zh'

export const vi = {
  pdfMarksTitle: 'Mục lục và dấu trang',
  pdfMarksPages: 'Trang',
  pdfMarksContents: 'Mục lục',
  pdfMarksBookmarks: 'Dấu trang',
  pdfMarksToggle: 'Dấu trang ở trang này',
  pdfMarksAdd: 'Thêm dấu trang tại đây',
  pdfMarksNone: 'Chưa có dấu trang',
  pdfMarksReading: 'Đang đọc dấu trang…',
  pdfMarksReadFailed: 'Không đọc được dấu trang của tệp này',
  pdfMarksName: 'Tên',
  pdfMarksMore: 'Tùy chọn khác cho {title}',
  pdfMarksEdit: 'Sửa mục lục',
  pdfMarksAddHere: 'Thêm trang này vào mục lục',
  pdfMarksPointHere: 'Trỏ đến trang này',
  pdfMarksDeeper: 'Vào trong một cấp',
  pdfMarksHigher: 'Ra ngoài một cấp',
  pdfMarksInsertBelow: 'Chèn bên dưới',
  pdfMarksMove: 'Di chuyển {title}',
  pdfMarksFixed: 'Không thể sửa mục lục này: có mục mở địa chỉ web hoặc thực hiện thao tác khác',
} as const satisfies Record<keyof typeof zh, string>
