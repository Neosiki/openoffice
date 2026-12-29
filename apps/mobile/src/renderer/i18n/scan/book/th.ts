import type { zh } from './zh'

export const th = {
  scanBookTabSource: 'หนังสือ',
  scanBookKindLabel: 'ประเภทการประมวลผล',
  scanBookKindDocument: 'เอกสาร',
  scanBookKindBook: 'หนังสือ',
  scanBookLayoutLabel: 'การจัดวางหน้า',
  scanBookLayoutSingle: 'หน้าเดียว',
  scanBookLayoutSpread: 'สองหน้า',
  scanBookOrderLabel: 'ลำดับหน้า',
  scanBookOrderLeftFirst: 'ซ้ายก่อน',
  scanBookOrderRightFirst: 'ขวาก่อน',
  scanBookFingerTitle: 'ลบนิ้วมือ',
  scanBookFingerHint: 'ลบนิ้วมือที่กดขอบหน้ากระดาษออก',
  scanBookSplitHandleTop: 'จุดจับด้านบนของเส้นแบ่งหน้า',
  scanBookSplitHandleCenter: 'จุดจับตรงกลางของเส้นแบ่งหน้า',
  scanBookSplitHandleBottom: 'จุดจับด้านล่างของเส้นแบ่งหน้า',
  scanBookErrPermissionDenied:
    'ต้องได้รับสิทธิ์ใช้กล้อง กรุณาอนุญาตการเข้าถึงกล้องในการตั้งค่าอุปกรณ์',
  scanBookScope: 'ใช้กับหน้า {a} และหน้า {b} ซึ่งมาจากรูปนี้',
  scanBookApply: 'ใช้',
  scanSplitCenter: 'เส้นอยู่กลาง',
} as const satisfies Record<keyof typeof zh, string>
