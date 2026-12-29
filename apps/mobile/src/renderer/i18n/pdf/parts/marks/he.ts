import type { zh } from './zh'

export const he = {
  pdfMarksTitle: 'תוכן עניינים וסימניות',
  pdfMarksPages: 'דפים',
  pdfMarksContents: 'תוכן עניינים',
  pdfMarksBookmarks: 'סימניות',
  pdfMarksToggle: 'סימנייה בדף זה',
  pdfMarksAdd: 'הוספת סימנייה כאן',
  pdfMarksNone: 'אין עדיין סימניות',
  pdfMarksReading: 'קריאת הסימניות…',
  pdfMarksReadFailed: 'לא ניתן לקרוא את הסימניות של קובץ זה',
  pdfMarksName: 'שם',
  pdfMarksMore: 'עוד אפשרויות עבור {title}',
  pdfMarksEdit: 'עריכת תוכן העניינים',
  pdfMarksAddHere: 'הוספת דף זה לתוכן העניינים',
  pdfMarksPointHere: 'הפניה לדף זה',
  pdfMarksDeeper: 'רמה אחת פנימה',
  pdfMarksHigher: 'רמה אחת החוצה',
  pdfMarksInsertBelow: 'הוספה מתחת',
  pdfMarksMove: 'העברת {title}',
  pdfMarksFixed:
    'לא ניתן לערוך תוכן עניינים זה: חלק מהפריטים פותחים כתובת אינטרנט או מבצעים פעולה אחרת',
} as const satisfies Record<keyof typeof zh, string>
