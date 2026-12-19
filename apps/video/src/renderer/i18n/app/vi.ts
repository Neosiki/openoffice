import type { zh } from './zh'

export const vi = {
  appName: 'Video',
  untitled: 'Video mới',
  loading: 'Đang mở trình chỉnh sửa video…',
  failEditor: 'Không thể khởi động trình chỉnh sửa video.',
  btnRetry: 'Thử lại',
  menuOpenProject: 'Mở dự án video…',
  menuExport: 'Xuất sang MP4…',
  exportFailed: 'Xuất không thành công: {error}',
  exporting: 'Đang xuất… {percent}%',
  exportDone: 'Đã lưu thành {name}.',
  exportShow: 'Hiện trong thư mục',
  btnCancel: 'Hủy',
  btnClose: 'Đóng',
} satisfies Record<keyof typeof zh, string>
