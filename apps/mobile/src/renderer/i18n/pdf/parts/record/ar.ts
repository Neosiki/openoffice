import type { zh } from './zh'

export const ar = {
  pdfRecordTool: 'تسجيل الصوت',
  pdfRecordHint: 'يُحفظ وقت كل ما تكتبه',
  pdfRecordPause: 'إيقاف مؤقت',
  pdfRecordFinish: 'إنهاء',
  pdfRecordBusy: 'يجري تسجيل ملاحظة صوتية. أنهِ ذلك التسجيل أولًا.',
  pdfRecordAdded: 'أُضيف التسجيل إلى المستند · {time}، {size}',
  pdfRecordFailed:
    'تعذّرت إضافة التسجيل إلى المستند. ستجده ضمن «تسجيلات غير محفوظة» في الشاشة الرئيسية.',
  pdfRecordListen: 'الاستماع إلى التسجيل',
  pdfRecordList: 'التسجيلات',
  pdfRecordMore: 'المزيد لـ {name}',
  pdfRecordDeleted: 'حُذف التسجيل. عند الحفظ يختفي الصوت من الملف أيضًا.',
} as const satisfies Record<keyof typeof zh, string>
