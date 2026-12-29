import type { en } from './en'

export const he = {
  settings: 'הגדרות',
  back: 'חזרה למסמכים',
  readFailed: 'לא ניתן היה לקרוא את הפרויקט.',
  tryAgain: 'ניסיון חוזר',
  newer:
    'התוכן המשותף נכתב בגרסה חדשה יותר של GenOffice. כאן אפשר רק לצפות בו. כדי לשנות אותו, עדכנו את האפליקציה.',
  unwritable: 'אי אפשר לכתוב בתיקייה הזו, ולכן אי אפשר לשנות את התוכן המשותף ואת רשימות המסמכים.',
  failedMissing: 'זה לא הצליח: הפריט כבר לא קיים.',
  failedUnwritable: 'לא נשמר: אי אפשר לכתוב בתיקייה הזו.',
  failedNewer: 'לא נשמר: התוכן המשותף נכתב בגרסה חדשה יותר של GenOffice.',
  failedFull: 'אין מקום לעוד תוכן משותף. הסירו קודם משהו.',
  failed: 'זה לא הצליח. נסו שוב.',
} satisfies Record<keyof typeof en, string>
