import type { zh } from './zh'

export const ar = {
  pdfMarksTitle: 'المحتويات والإشارات المرجعية',
  pdfMarksPages: 'الصفحات',
  pdfMarksContents: 'المحتويات',
  pdfMarksBookmarks: 'الإشارات المرجعية',
  pdfMarksToggle: 'إشارة مرجعية لهذه الصفحة',
  pdfMarksAdd: 'إضافة إشارة مرجعية هنا',
  pdfMarksNone: 'لا توجد إشارات مرجعية بعد',
  pdfMarksReading: 'جارٍ قراءة الإشارات المرجعية…',
  pdfMarksReadFailed: 'تعذرت قراءة الإشارات المرجعية لهذا الملف',
  pdfMarksName: 'الاسم',
  pdfMarksMore: 'المزيد من الخيارات لـ {title}',
  pdfMarksEdit: 'تحرير المحتويات',
  pdfMarksAddHere: 'إضافة هذه الصفحة إلى المحتويات',
  pdfMarksPointHere: 'التوجيه إلى هذه الصفحة',
  pdfMarksDeeper: 'مستوى واحد إلى الداخل',
  pdfMarksHigher: 'مستوى واحد إلى الخارج',
  pdfMarksInsertBelow: 'إدراج أدناه',
  pdfMarksMove: 'نقل {title}',
  pdfMarksFixed: 'لا يمكن تحرير هذه المحتويات: بعض العناصر تفتح عنوان ويب أو تنفذ إجراءً آخر',
} as const satisfies Record<keyof typeof zh, string>
