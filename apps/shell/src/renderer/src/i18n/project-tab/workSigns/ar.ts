import type { en } from './en'

export const ar = {
  tabMark: 'يوجد ما يستحق الاطلاع',

  homeAsking:
    '{count, plural, zero {# سؤال} one {سؤال واحد} two {سؤالان} few {# أسئلة} many {# سؤالًا} other {# سؤال}}',
  homeStopped: 'متوقف: {count}',
  homeMade:
    '{count, plural, zero {# مستند جديد} one {مستند جديد واحد} two {مستندان جديدان} few {# مستندات جديدة} many {# مستندًا جديدًا} other {# مستند جديد}}',
  homeWriting: 'قيد الكتابة: {count}',
} satisfies Record<keyof typeof en, string>
