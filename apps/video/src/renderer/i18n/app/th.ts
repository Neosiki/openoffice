import type { zh } from './zh'

export const th = {
  appName: 'วิดีโอ',
  untitled: 'วิดีโอใหม่',
  loading: 'กำลังเปิดตัวแก้ไขวิดีโอ…',
  failEditor: 'ไม่สามารถเริ่มตัวแก้ไขวิดีโอได้',
  btnRetry: 'ลองอีกครั้ง',
  menuOpenProject: 'เปิดโปรเจกต์วิดีโอ…',
  menuExport: 'ส่งออกเป็น MP4…',
  exportFailed: 'ส่งออกไม่สำเร็จ: {error}',
  exporting: 'กำลังส่งออก… {percent}%',
  exportDone: 'บันทึกเป็น {name} แล้ว',
  exportShow: 'แสดงในโฟลเดอร์',
  btnCancel: 'ยกเลิก',
  btnClose: 'ปิด',
} satisfies Record<keyof typeof zh, string>
