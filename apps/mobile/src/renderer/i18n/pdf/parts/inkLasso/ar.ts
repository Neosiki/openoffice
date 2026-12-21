import type { zh } from './zh'

export const ar = {
  pdfInkLassoHint: 'ارسم حول العناصر بالقلم لتحديدها',
  pdfInkLassoMenu: 'الكتابة المحددة',
  pdfInkLassoFrame: 'التحديد، اسحب للنقل',
  pdfInkLassoResize: 'تغيير الحجم',
  pdfInkLassoRotate: 'تدوير',
  pdfInkLassoCopy: 'نسخ',
  pdfInkLassoCut: 'قص',
  pdfInkLassoPaste: 'لصق',
  pdfInkLassoDelete: 'حذف',
  pdfInkLassoCopied: 'تم النسخ',
  pdfInkLassoHasReplies: 'الكتابة التي عليها ردود يمكن نقلها أو حذفها كاملة فقط',
} as const satisfies Record<keyof typeof zh, string>
