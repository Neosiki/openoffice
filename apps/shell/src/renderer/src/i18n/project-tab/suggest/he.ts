import type { en } from './en'

export const he = {
  title: 'ערכים שחוזרים במסמכים',
  titleCount: 'ערכים שחוזרים במסמכים: {count}',
  lead: 'הוסיפו אותם לתוכן המשותף, וכשתשנו אחד מהם האפליקציה תמצא את המקומות שצריך לעדכן. הם נמצאו במחשב הזה.',
  reading: 'בסריקת המסמכים…',
  none: 'אין ערך אחר שחוזר בכמה מסמכים.',
  take: 'הוספת ״{name}״',
  name: 'שם עבור {value}',
  used: '{documents, plural, one {מסמך אחד} two {שני מסמכים} other {# מסמכים}}, {places, plural, one {מקום אחד} two {שני מקומות} other {# מקומות}}',
  link: 'זהה ל״{label}״ בקובץ {file}. קשרו ביניהם, והאפליקציה תודיע כשהתא הזה ישתנה.',
  dismiss: 'לא להציג שוב',
  dismissed: '״{name}״ לא יוצג שוב.',
  more: 'הצגת עוד {count}',
  textHint: 'טקסט, כמו שם של מקום, אפשר להוסיף בעצמכם.',
  cancel: 'ביטול',
  add: 'הוספת {count, plural, one {ערך אחד} two {שני ערכים} other {# ערכים}}',
} satisfies Record<keyof typeof en, string>
