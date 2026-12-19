import type { zh } from './zh'

export const ar = {
  untitled: 'صورة بلا عنوان',
  dlgSaveTitle: 'حفظ الصورة',
  btnSave: 'حفظ',
  btnDontSave: 'عدم الحفظ',
  btnCancel: 'إلغاء',
  closeUnsavedMsg: 'هل تريد حفظ التغييرات على هذه الصورة؟',
  closeUnsavedDetail: 'ستفقد تغييراتك إذا لم تحفظها.',
  flattenMsg: 'ستصبح الأجزاء الشفافة بيضاء. هل تريد الحفظ بتنسيق JPEG؟',
  flattenDetail: 'للحفاظ على الشفافية، احفظ بتنسيق PNG أو WebP.',
  failUnreadable: 'تعذّرت قراءة الملف.',
  failNotPicture: 'هذه ليست صورة PNG أو JPEG أو WebP أو GIF أو BMP.',
} satisfies Record<keyof typeof zh, string>
