import type { en } from './en'

export const ar = {
  title: 'محادثة المشروع',
  open: 'توسيع محادثة المشروع',
  collapse: 'طيّ محادثة المشروع',
  folderGone:
    'تعذّر العثور على مجلد المشروع، لذا لم يُرسَل شيء. إن كنت نقلته فاختر موقعه الجديد في الإعدادات.',
} satisfies Record<keyof typeof en, string>
