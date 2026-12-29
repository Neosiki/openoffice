import type { zh } from './zh'

export const ar = {
  pdfFlowScanned: 'هذه الصفحة صورة ممسوحة ضوئيًا بلا نص.',
  pdfFlowUnreadable: 'لا يمكن قراءة نص هذه الصفحة بشكل صحيح.',
  pdfFlowDoubtful: 'قد يختلف ترتيب النص في هذه الصفحة عن الأصل.',
  pdfFlowEmpty: 'هذه الصفحة فارغة.',
  pdfFlowShowPage: 'عرض الصفحة كما هي',
  pdfFlowPicture: 'صورة',
  pdfFlowTable: 'جدول',
  pdfFlowLetter: 'أ',
} as const satisfies Record<keyof typeof zh, string>
