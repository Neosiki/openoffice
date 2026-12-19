import type { zh } from './zh'

export const ar = {
  appName: 'فيديو',
  untitled: 'فيديو جديد',
  loading: 'جارٍ فتح محرر الفيديو…',
  failEditor: 'تعذّر بدء محرر الفيديو.',
  btnRetry: 'إعادة المحاولة',
  menuOpenProject: 'فتح مشروع فيديو…',
  menuExport: 'تصدير إلى MP4…',
  exportFailed: 'فشل التصدير: {error}',
  exporting: 'جارٍ التصدير… {percent}%',
  exportDone: 'تم الحفظ باسم {name}.',
  exportShow: 'إظهار في المجلد',
  btnCancel: 'إلغاء',
  btnClose: 'إغلاق',
} satisfies Record<keyof typeof zh, string>
