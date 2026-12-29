import type { en } from './en'

export const he = {
  title: 'הגדרות',
  general: 'כללי',
  folder: 'תיקייה',
  switches: 'מה ה-AI קורא וזוכר',
  gone: 'הפרויקט כבר לא ברשימה. אפשר להוסיף שוב את התיקייה שלו בבית, תחת ״פרויקטים״.',
  list: 'רשימת הפרויקטים',

  homeOld: '{count, plural, one {מקום ישן אחד} two {שני מקומות ישנים} other {# מקומות ישנים}}',
  homeToConfirm: '{count, plural, one {מסמך אחד} two {שני מסמכים} other {# מסמכים}} לבדיקה',
} satisfies Record<keyof typeof en, string>
