import type { zh } from './zh'

export const he = {
  scanInsertEntry: 'סריקה והוספה',
  scanInsertTitle: 'סריקה והוספה',
  scanInsertStartHint: 'העמודים הסרוקים מתווספים לקובץ PDF זה ונמחקים עם הסגירה.',
  scanInsertPageSizeHint:
    'גודל העמודים שנוספו תואם לעמוד הקודם (או לעמוד הבא כאשר מוסיפים בהתחלה).',
  scanInsertSheetCount: 'הוספת {n} עמודים סרוקים.',
  scanInsertSheetCountOne: 'הוספת עמוד סרוק אחד.',
  scanInsertPreparing: 'מכין עמודים סרוקים…',
  scanInsertFailed: 'לא ניתן היה להוסיף את העמודים הסרוקים.',
  scanInsertNext: 'בחירת מיקום',
  scanInsertDiscardConfirm: 'למחוק את העמודים שנסרקו?',
} as const satisfies Record<keyof typeof zh, string>
