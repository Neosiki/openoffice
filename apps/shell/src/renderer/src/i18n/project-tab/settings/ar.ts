import type { en } from './en'

export const ar = {
  title: 'الإعدادات',
  general: 'عام',
  folder: 'المجلد',
  switches: 'ما يقرؤه الذكاء الاصطناعي وما يتذكّره',
  gone: 'لم يعد هذا المشروع في القائمة. يمكنك إضافة مجلده مجددًا من «الرئيسية»، ضمن «المشاريع».',
  list: 'قائمة المشاريع',

  homeOld:
    '{count, plural, zero {# موضع قديم} one {موضع قديم واحد} two {موضعان قديمان} few {# مواضع قديمة} many {# موضعًا قديمًا} other {# موضع قديم}}',
  homeToConfirm:
    '{count, plural, zero {# مستند} one {مستند واحد} two {مستندان} few {# مستندات} many {# مستندًا} other {# مستند}} للمراجعة',
} satisfies Record<keyof typeof en, string>
