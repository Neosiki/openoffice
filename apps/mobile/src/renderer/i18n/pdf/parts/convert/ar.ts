import type { zh } from './zh'

export const ar = {
  pdfConvertMenu: 'التحويل إلى Word أو Excel أو صور',
  pdfConvertTitle: 'التحويل إلى تنسيق آخر',
  pdfConvertFormat: 'التنسيق',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'صورة',
  pdfConvertText: 'نص',
  pdfConvertPages: 'الصفحات',
  pdfConvertAllPages: 'الكل',
  pdfConvertThisPage: 'هذه الصفحة',
  pdfConvertSomePages: 'اختيار',
  pdfConvertNote:
    'يتم التحويل على هذا الجهاز ولا يُرسل شيء إلى الخارج. يبقى الأصل كما هو ويُنشأ ملف جديد. قد يختلف شكل الصفحات المعقدة.',
  pdfConvertMarks:
    'لا يظهر خط اليد والتمييز ومربعات النص والصور المضافة وما شابهها في الصفحات المنقولة كنص. للاحتفاظ بها، حوّل إلى صور.',
  pdfConvertTape: 'النص المغطى بالشريط يظهر في الملف الجديد ويمكن قراءته.',
  pdfConvertMemos: 'لا يُضاف محتوى الملاحظات إلى الملف الجديد.',
  pdfConvertMakeWord: 'إنشاء ملف Word',
  pdfConvertMakeExcel: 'إنشاء ملف Excel',
  pdfConvertMakePicture: 'إنشاء ملف صورة',
  pdfConvertMakeText: 'إنشاء ملف نصي',
  pdfConvertNoText: 'هذه الصفحات ممسوحة ضوئيًا وبلا نص. تعرّف على النص أولًا ثم حوّلها.',
  pdfConvertDenied: 'لا يسمح هذا المستند بنسخ محتواه، لذلك لا يمكن تحويله.',
  pdfConvertAsPictures: 'صفحات أُدرجت كصور لتعذّر نقل نصها: {pages}',
  pdfConvertLeftOut: 'صفحات تعذّر تحويلها: {pages}',
  pdfConvertNoPassword: 'الملف الجديد غير محمي بكلمة مرور.',
} as const satisfies Record<keyof typeof zh, string>
