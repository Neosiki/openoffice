import type { en } from './en'

export const he = {
  tabMark: 'יש משהו שכדאי לראות',

  homeAsking: '{count, plural, one {שאלה אחת} two {שתי שאלות} other {# שאלות}}',
  homeStopped: 'נעצרו: {count}',
  homeMade: '{count, plural, one {מסמך חדש אחד} two {שני מסמכים חדשים} other {# מסמכים חדשים}}',
  homeWriting: 'בכתיבה: {count}',
} satisfies Record<keyof typeof en, string>
