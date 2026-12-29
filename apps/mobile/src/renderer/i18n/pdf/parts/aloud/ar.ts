import type { zh } from './zh'

export const ar = {
  pdfAloudMenu: 'القراءة بصوت عالٍ',
  pdfAloudPrevious: 'الجملة السابقة',
  pdfAloudNext: 'الجملة التالية',
  pdfAloudPlay: 'قراءة',
  pdfAloudPause: 'إيقاف مؤقت',
  pdfAloudVoice: 'الصوت',
  pdfAloudVoiceNumber: 'صوت {language} {n}',
  pdfAloudClose: 'إغلاق القراءة',
  pdfAloudNoText: 'لا يوجد نص للقراءة.',
  pdfAloudNoVoice:
    'لا يوجد صوت لهذه اللغة ({language}). نزّل صوتًا من إعدادات الهاتف ضمن تحويل النص إلى كلام.',
  pdfAloudNoEngine: 'لا توجد في هذا الهاتف ميزة تحويل النص إلى كلام. تحقّق من إعدادات الهاتف.',
  pdfAloudRecording: 'لا يمكن القراءة بصوت عالٍ أثناء التسجيل.',
  pdfAloudFailed: 'تعذّرت القراءة. حاول مرة أخرى.',
} as const satisfies Record<keyof typeof zh, string>
