import type { en } from './en'

export const ar = {
  changed: 'غيّرت «{name}» إلى {value}.',
  changedMore:
    'غيّرت «{name}» إلى {value}، وأيضًا {count, plural, zero {# قيمة أخرى} one {قيمة أخرى واحدة} two {قيمتين أخريين} few {# قيم أخرى} many {# قيمة أخرى} other {# قيمة أخرى}}.',
  left: 'في «{project}»، ما زال المحتوى القديم في {documents, plural, zero {# مستند آخر} one {مستند آخر واحد} two {مستندين آخرين} few {# مستندات أخرى} many {# مستندًا آخر} other {# مستند آخر}} ({places, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}).',
  linkDiffers: 'يختلف هذا عن «{label}» في {file}.',
  linkDiffersFile: 'يختلف هذا عمّا في {file}.',
  align: 'عرض المواضع المطلوب توحيدها',
  keep: 'في هذا المستند فقط',
  openFile: 'فتح {file}',
  close: 'إغلاق',
  line: 'محتوى مشترك تغيّر في هذا المستند',
  reach: 'اضغط {key} للانتقال إلى هذه الرسالة.',
} satisfies Record<keyof typeof en, string>
