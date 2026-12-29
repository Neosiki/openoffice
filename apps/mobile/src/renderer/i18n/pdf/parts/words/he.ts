import type { zh } from './zh'

export const he = {
  pdfWordsTurn: 'המרה לטקסט',
  pdfWordsToText: 'לטקסט',
  pdfWordsCorrect: 'אפשר לתקן כאן אותיות שגויות.',
  pdfWordsNothing: 'לא ניתן היה לקרוא את הכתב. אפשר להקליד את הטקסט.',
  pdfWordsBox: 'המרה לתיבת טקסט',
  pdfWordsCopy: 'העתקת הטקסט בלבד',
  pdfWordsCopied: 'הטקסט הועתק',
  pdfWordsCopyFailed: 'לא ניתן היה להעתיק את הטקסט',
  pdfWordsReading: 'כתב היד נקרא',
  pdfWordsReadFailed: 'לא ניתן היה לקרוא את כתב היד. אפשר לנסות שוב.',
  pdfWordsTitle: 'זיהוי כתב יד',
  pdfWordsAbout:
    'כדי להמיר כתב יד לטקסט או לחפש בו, צריך להוריד פעם אחת את נתוני הזיהוי (כ־20MB). אחרי זה הכול פועל בלי אינטרנט.',
  pdfWordsStays: 'מה שכותבים נקרא במכשיר הזה בלבד ולא נשלח החוצה.',
  pdfWordsMlKit:
    'ב־Android,‏ Google ML Kit שולח ל־Google נתוני שימוש כמו פרטי המכשיר, גרסת האפליקציה וקודי שגיאה.',
  pdfWordsWifi: 'הורדה ב־Wi‑Fi בלבד',
  pdfWordsGet: 'הורדה',
  pdfWordsGetting: 'נתוני הזיהוי יורדים',
  pdfWordsGettingOn: 'ההורדה נמשכת גם אם סוגרים את החלון.',
  pdfWordsReady: 'נתוני זיהוי כתב היד הורדו',
  pdfWordsOffline: 'אין חיבור לאינטרנט. יש להתחבר ולהוריד שוב.',
  pdfWordsNoWifi: 'אין Wi‑Fi. יש להתחבר ל־Wi‑Fi או לכבות את המתג שלמעלה ולהוריד שוב.',
  pdfWordsNoSpace: 'אין מספיק מקום. יש לפנות מקום ולהוריד שוב.',
  pdfWordsNotHere: 'המכשיר הזה לא יכול לקרוא כתב יד.',
  pdfWordsFailed: 'לא ניתן היה להוריד את נתוני הזיהוי. אפשר לנסות שוב בעוד רגע.',
  pdfWordsFind: 'חיפוש גם בכתב יד',
  pdfWordsFindClose: 'לא להציע חיפוש בכתב יד',
  pdfWordsHit: 'כתב יד',
} as const satisfies Record<keyof typeof zh, string>
