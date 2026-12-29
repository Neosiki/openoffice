import type { zh } from './zh'

export const he = {
  pdfOcrOffer: 'יש עמודים סרוקים',
  pdfOcrStart: 'זיהוי טקסט',
  pdfOcrPreparing: 'מחפש עמודים לקריאה…',
  pdfOcrReading: 'קורא טקסט… (עמוד {page} מתוך {total})',
  pdfOcrStop: 'עצירה',
  pdfOcrStopped: 'נעצר אחרי קריאת {done} מתוך {total} עמודים',
  pdfOcrResume: 'המשך',
  pdfOcrRetry: 'ניסיון חוזר',
  pdfOcrProtected:
    'במסמך שמוגן בסיסמה הטקסט בעמודים סרוקים לא מזוהה. אפשר לעשות זאת בעותק שנפתח באמצעות ‘{tool}’ בכלי ה-PDF.',
  pdfOcrClose: 'סגירת ההודעה',
  pdfOcrMenu: 'זיהוי טקסט בעמודים סרוקים',
  pdfOcrDone: 'כל הטקסט נקרא. עכשיו אפשר לחפש בו ולהעתיק אותו.',
  pdfOcrDoneFailed: 'הטקסט נקרא, אבל יש עמודים שלא ניתן היה לקרוא: {pages}',
  pdfOcrNoText: 'לא נמצא טקסט בעמודים הסרוקים.',
  pdfOcrAllText: 'אין עוד עמודים לזיהוי.',
  pdfOcrNotSaved: 'המסמך נשמר, אבל לא ניתן היה להוסיף לקובץ את הטקסט שזוהה.',
  pdfOcrGettingModel: 'מכין את מודל זיהוי הטקסט (פעם אחת בלבד)…',
} as const satisfies Record<keyof typeof zh, string>
