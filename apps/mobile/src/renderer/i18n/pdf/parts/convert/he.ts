import type { zh } from './zh'

export const he = {
  pdfConvertMenu: 'המרה ל-Word, ל-Excel או לתמונות',
  pdfConvertTitle: 'המרה לתבנית אחרת',
  pdfConvertFormat: 'תבנית',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'תמונה',
  pdfConvertText: 'טקסט',
  pdfConvertPages: 'עמודים',
  pdfConvertAllPages: 'הכול',
  pdfConvertThisPage: 'העמוד הזה',
  pdfConvertSomePages: 'בחירה',
  pdfConvertNote:
    'ההמרה נעשית במכשיר הזה ודבר אינו נשלח החוצה. המקור נשאר כפי שהוא ונוצר קובץ חדש. עמודים מורכבים עשויים להיראות אחרת.',
  pdfConvertMarks:
    'כתב יד, הדגשות, תיבות טקסט, תמונות שנוספו וכדומה אינם מופיעים בעמודים שמועברים כטקסט. כדי לשמור אותם, המירו לתמונות.',
  pdfConvertTape: 'טקסט שמכוסה בסרט גלוי בקובץ החדש.',
  pdfConvertMemos: 'תוכן ההערות אינו נכלל בקובץ החדש.',
  pdfConvertMakeWord: 'יצירת קובץ Word',
  pdfConvertMakeExcel: 'יצירת קובץ Excel',
  pdfConvertMakePicture: 'יצירת קובץ תמונה',
  pdfConvertMakeText: 'יצירת קובץ טקסט',
  pdfConvertNoText: 'העמודים האלה הם סריקות ללא טקסט. יש לזהות קודם את הטקסט ואז להמיר.',
  pdfConvertDenied: 'המסמך הזה אינו מאפשר להעתיק את תוכנו, ולכן אי אפשר להמיר אותו.',
  pdfConvertAsPictures: 'עמודים שנכנסו כתמונות כי לא ניתן היה להעביר את הטקסט: {pages}',
  pdfConvertLeftOut: 'עמודים שלא ניתן היה להמיר: {pages}',
  pdfConvertNoPassword: 'הקובץ החדש אינו מוגן בסיסמה.',
} as const satisfies Record<keyof typeof zh, string>
