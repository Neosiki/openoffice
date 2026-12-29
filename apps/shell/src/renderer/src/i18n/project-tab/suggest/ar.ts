import type { en } from './en'

export const ar = {
  title: 'قيم تتكرر في المستندات',
  titleCount: 'قيم تتكرر في المستندات: {count}',
  lead: 'أضفها إلى المحتوى المشترك، وعندما تغيّر إحداها يجد التطبيق المواضع التي تحتاج إلى توحيد. عُثر عليها على هذا الحاسوب.',
  reading: 'جارٍ تصفّح المستندات…',
  none: 'لا توجد قيمة أخرى تتكرر في عدة مستندات.',
  take: 'إضافة «{name}»',
  name: 'اسم القيمة {value}',
  used: '{documents, plural, zero {# مستند} one {مستند واحد} two {مستندان} few {# مستندات} many {# مستندًا} other {# مستند}}، {places, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}',
  link: 'يطابق «{label}» في {file}. اربطهما، وسيخبرك التطبيق عندما تتغيّر تلك الخلية.',
  dismiss: 'عدم الإظهار مجددًا',
  dismissed: 'لن يظهر «{name}» مجددًا.',
  more: 'عرض {count} أخرى',
  textHint: 'يمكنك إضافة نص، كاسم مكان، بنفسك.',
  cancel: 'إلغاء',
  add: 'إضافة {count, plural, zero {# قيمة} one {قيمة واحدة} two {قيمتين} few {# قيم} many {# قيمة} other {# قيمة}}',
} satisfies Record<keyof typeof en, string>
