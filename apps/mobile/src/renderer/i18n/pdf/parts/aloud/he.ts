import type { zh } from './zh'

export const he = {
  pdfAloudMenu: 'הקראה',
  pdfAloudPrevious: 'המשפט הקודם',
  pdfAloudNext: 'המשפט הבא',
  pdfAloudPlay: 'הקראה',
  pdfAloudPause: 'השהיה',
  pdfAloudVoice: 'קול',
  pdfAloudVoiceNumber: 'קול {language} {n}',
  pdfAloudClose: 'סגירת ההקראה',
  pdfAloudNoText: 'אין טקסט להקראה.',
  pdfAloudNoVoice:
    'אין קול לשפה הזו ({language}). אפשר להוריד קול בהגדרות הטלפון, תחת המרת טקסט לדיבור.',
  pdfAloudNoEngine: 'בטלפון הזה אין המרת טקסט לדיבור. כדאי לבדוק את הגדרות הטלפון.',
  pdfAloudRecording: 'אי אפשר להקריא בזמן הקלטה.',
  pdfAloudFailed: 'ההקראה נכשלה. נסו שוב.',
} as const satisfies Record<keyof typeof zh, string>
