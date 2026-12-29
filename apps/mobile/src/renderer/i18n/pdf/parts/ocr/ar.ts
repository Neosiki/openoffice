import type { zh } from './zh'

export const ar = {
  pdfOcrOffer: 'توجد صفحات ممسوحة ضوئيًا',
  pdfOcrStart: 'التعرّف على النص',
  pdfOcrPreparing: 'جارٍ البحث عن صفحات لقراءتها…',
  pdfOcrReading: 'جارٍ قراءة النص… (الصفحة {page} من {total})',
  pdfOcrStop: 'إيقاف',
  pdfOcrStopped: 'توقّف بعد قراءة {done} من {total} صفحات',
  pdfOcrResume: 'متابعة',
  pdfOcrRetry: 'إعادة المحاولة',
  pdfOcrProtected:
    'لا يتم التعرّف على نص الصفحات الممسوحة ضوئيًا في مستند محمي بكلمة مرور. يمكن ذلك في نسخة أُزيل قفلها باستخدام «{tool}» في أدوات PDF.',
  pdfOcrClose: 'إغلاق الإشعار',
  pdfOcrMenu: 'التعرّف على نص الصفحات الممسوحة ضوئيًا',
  pdfOcrDone: 'تمت قراءة النص كله. يمكنك الآن البحث فيه ونسخه.',
  pdfOcrDoneFailed: 'تمت قراءة النص، لكن تعذّرت قراءة بعض الصفحات: {pages}',
  pdfOcrNoText: 'لم يُعثر على نص في الصفحات الممسوحة ضوئيًا.',
  pdfOcrAllText: 'لا توجد صفحات أخرى للتعرّف عليها.',
  pdfOcrNotSaved: 'تم حفظ المستند، لكن تعذّرت إضافة النص الذي تم التعرّف عليه إلى الملف.',
  pdfOcrGettingModel: 'جارٍ تجهيز نموذج التعرّف على النص (لمرة واحدة فقط)…',
} as const satisfies Record<keyof typeof zh, string>
