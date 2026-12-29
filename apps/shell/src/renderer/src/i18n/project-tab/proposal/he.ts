import type { en } from './en'

export const he = {
  title: 'שינוי התוכן המשותף',
  lead: 'רק מה שמסומן ישתנה. המסמכים יישארו כמו שהם עד שתעדכנו אותם.',
  isNew: 'חדש:',
  becomes: 'ובמקומו',
  from: 'ה-AI קרא את זה בקובץ {file}',
  changedSince: 'הערך הנוכחי השתנה אחרי ההצעה הזו.',
  goneSince: 'הפריט הוסר מהתוכן המשותף אחרי ההצעה. הוא יתווסף מחדש.',
  apply: 'שינוי והצגת מקומות לעדכון',
  add: 'הוספה לתוכן המשותף',
  dismiss: 'דחייה',

  applied: 'התקבל',
  dismissed: 'נדחה',
  leftOut: 'לא נכלל',
  tickedOnly: 'התקבל רק מה שסומן.',
  unknown: 'אפשר לראות את ההצעה הזו רק במחשב שבו היא נוצרה.',
} satisfies Record<keyof typeof en, string>
