import type { zh } from './zh'

export const ar = {
  pdfTapeTool: 'شريط',
  pdfTapeHint: 'اسحب فوق النص لتغطيته',
  pdfTapeShowAll: 'إظهار الكل',
  pdfTapeCoverAll: 'تغطية من جديد',
  pdfTapeRemoveAll: 'إزالة الكل',
  pdfTapeRemoved: 'الأشرطة المُزالة: {n}',
  pdfTapeStrip: 'شريط {n}',
  pdfTapeCount: 'شريط: {n}',
} as const satisfies Record<keyof typeof zh, string>
