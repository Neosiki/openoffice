import type { zh } from './zh'

export const th = {
  scanInsertEntry: 'สแกนแล้วแทรก',
  scanInsertTitle: 'สแกนแล้วแทรก',
  scanInsertStartHint: 'หน้าที่สแกนจะถูกแทรกลงใน PDF นี้โดยตรง และลบไฟล์สแกนชั่วคราวเมื่อปิด',
  scanInsertPageSizeHint:
    'ขนาดของหน้าที่แทรกจะตรงกับหน้าก่อนหน้า (หรือหน้าถัดไปหากแทรกไว้ด้านหน้าสุด)',
  scanInsertSheetCount: 'แทรก {n} หน้าที่สแกน',
  scanInsertSheetCountOne: 'แทรก 1 หน้าที่สแกน',
  scanInsertPreparing: 'กำลังเตรียมหน้าที่สแกน…',
  scanInsertFailed: 'ไม่สามารถแทรกหน้าที่สแกนได้',
  scanInsertNext: 'เลือกตำแหน่ง',
  scanInsertDiscardConfirm: 'ทิ้งหน้าที่สแกนไว้หรือไม่',
} as const satisfies Record<keyof typeof zh, string>
