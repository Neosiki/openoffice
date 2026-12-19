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
  speechAskTitle: 'สร้างคำบรรยายจากเสียงพูดไหม',
  speechAsk:
    'ต้องดาวน์โหลดโมเดลเสียงพูด ({size} MB) เพียงครั้งเดียว เสียงจะประมวลผลในคอมพิวเตอร์เครื่องนี้เท่านั้นและไม่ส่งออกไปที่ใด',
  speechGet: 'ดาวน์โหลด',
  speechGetting: 'กำลังดาวน์โหลดโมเดลเสียงพูด… {percent}%',
  speechHearing: 'กำลังถอดเสียงพูด… {percent}%',
  speechNoModel: 'ต้องดาวน์โหลดโมเดลเสียงพูดก่อนจึงจะสร้างคำบรรยายจากเสียงพูดได้',
  speechGetFailed: 'ดาวน์โหลดโมเดลเสียงพูดไม่สำเร็จ ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง',
  speechFailed: 'ถอดเสียงพูดไม่สำเร็จ ลองอีกครั้ง',
  speechStopped: 'หยุดถอดเสียงแล้ว',
} satisfies Record<keyof typeof zh, string>
