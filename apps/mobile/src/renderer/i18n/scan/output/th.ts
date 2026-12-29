import type { zh } from './zh'

export const th = {
  scanPaperLabel: 'ขนาดกระดาษ',
  scanPaperImageSize: 'ตามขนาดรูปภาพ',
  scanQualityLabel: 'คุณภาพ',
  scanQualityOriginal: 'คุณภาพเดิม',
  scanQualityBalanced: 'ปกติ',
  scanQualityCompact: 'ขนาดเล็ก',
  scanRecentNamesLabel: 'ชื่อล่าสุด',
  scanCopyAllText: 'คัดลอกข้อความทั้งหมด',
  scanCopiedTextToast: 'คัดลอกข้อความจากทุกหน้าแล้ว',
  scanAskAi: 'ถาม AI',
  scanDeleteAfterExportConfirm: 'ส่งออกเสร็จสิ้น ต้องการลบชุดนี้หรือไม่?',
  scanDeleteAfterExportDelete: 'ลบ',
  scanDeleteAfterExportKeep: 'เก็บไว้',
  scanErrStorageFull: 'พื้นที่จัดเก็บไม่เพียงพอ ชุดสแกนยังคงถูกบันทึกไว้',
  scanErrCopyFailed: 'ไม่สามารถคัดลอกข้อความได้',
  scanMakeFile: 'สร้างไฟล์',
  scanSizeAbout: 'ประมาณ {size}',
  scanResultKeep: 'ยังไม่ได้บันทึก บันทึกหรือแชร์เพื่อเก็บไฟล์ไว้',
  scanOcrModelLoading:
    'กำลังดาวน์โหลดโมเดลรู้จำข้อความ เชื่อมต่ออินเทอร์เน็ตไว้แล้วลองอีกครั้งในอีกสักครู่',
} as const satisfies Record<keyof typeof zh, string>
