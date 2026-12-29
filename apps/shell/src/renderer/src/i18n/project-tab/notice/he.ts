import type { en } from './en'

export const he = {
  changed: 'שיניתם את ״{name}״. הערך החדש: {value}.',
  changedMore:
    'שיניתם את ״{name}״ (הערך החדש: {value}), ועוד {count, plural, one {ערך אחד} two {שני ערכים} other {# ערכים}}.',
  left: 'בפרויקט ״{project}״ התוכן הישן עדיין נמצא {documents, plural, one {במסמך אחד נוסף} two {בשני מסמכים נוספים} other {ב-# מסמכים נוספים}} ({places, plural, one {מקום אחד} two {שני מקומות} other {# מקומות}}).',
  linkDiffers: 'זה שונה מ״{label}״ בקובץ {file}.',
  linkDiffersFile: 'זה שונה ממה שבקובץ {file}.',
  align: 'הצגת מקומות לעדכון',
  keep: 'רק במסמך הזה',
  openFile: 'פתיחת {file}',
  close: 'סגירה',
  line: 'תוכן משותף שהשתנה במסמך הזה',
  reach: 'הקישו {key} כדי לעבור להודעה הזו.',
} satisfies Record<keyof typeof en, string>
