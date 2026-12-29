import type { zh } from './zh'

export const ar = {
  pdfWordsTurn: 'تحويل إلى نص',
  pdfWordsToText: 'إلى نص',
  pdfWordsCorrect: 'يمكنك تصحيح الحروف الخاطئة هنا.',
  pdfWordsNothing: 'تعذّرت قراءة الكتابة. يمكنك كتابة النص بنفسك.',
  pdfWordsBox: 'تحويل إلى مربع نص',
  pdfWordsCopy: 'نسخ النص فقط',
  pdfWordsCopied: 'نُسخ النص',
  pdfWordsCopyFailed: 'تعذّر نسخ النص',
  pdfWordsReading: 'تجري قراءة خط اليد',
  pdfWordsReadFailed: 'تعذّرت قراءة خط اليد. حاول مرة أخرى.',
  pdfWordsTitle: 'التعرّف على خط اليد',
  pdfWordsAbout:
    'لتحويل خط اليد إلى نص أو البحث فيه، يجب تنزيل بيانات التعرّف (نحو 20 ميغابايت) مرة واحدة. بعد ذلك يعمل دون إنترنت.',
  pdfWordsStays: 'يُقرأ ما تكتبه على هذا الجهاز فقط ولا يُرسل إلى الخارج.',
  pdfWordsMlKit:
    'على Android، يرسل Google ML Kit إلى Google بيانات استخدام مثل معلومات الجهاز وإصدار التطبيق ورموز الأخطاء.',
  pdfWordsWifi: 'التنزيل عبر Wi‑Fi فقط',
  pdfWordsGet: 'تنزيل',
  pdfWordsGetting: 'يجري تنزيل بيانات التعرّف',
  pdfWordsGettingOn: 'يستمر التنزيل حتى إذا أغلقت هذه النافذة.',
  pdfWordsReady: 'نُزّلت بيانات التعرّف على خط اليد',
  pdfWordsOffline: 'لا يوجد اتصال بالإنترنت. اتصل ثم نزّل مرة أخرى.',
  pdfWordsNoWifi: 'لا توجد شبكة Wi‑Fi. اتصل بشبكة Wi‑Fi أو أوقف المفتاح أعلاه ثم نزّل مرة أخرى.',
  pdfWordsNoSpace: 'مساحة التخزين غير كافية. أفرغ بعض المساحة ثم نزّل مرة أخرى.',
  pdfWordsNotHere: 'لا يستطيع هذا الجهاز قراءة خط اليد.',
  pdfWordsFailed: 'تعذّر تنزيل بيانات التعرّف. حاول مرة أخرى بعد قليل.',
  pdfWordsFind: 'البحث في خط اليد أيضًا',
  pdfWordsFindClose: 'عدم اقتراح البحث في خط اليد',
  pdfWordsHit: 'خط اليد',
} as const satisfies Record<keyof typeof zh, string>
