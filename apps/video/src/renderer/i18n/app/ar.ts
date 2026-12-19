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
  speechAskTitle: 'إنشاء ترجمة من الكلام؟',
  speechAsk:
    'يلزم تنزيل نموذج التعرّف على الكلام ({size} م.ب) مرة واحدة. يُعالَج الصوت على هذا الكمبيوتر فقط ولا يُرسَل إلى أي مكان.',
  speechGet: 'تنزيل',
  speechGetting: 'جارٍ تنزيل نموذج الكلام… {percent}%',
  speechHearing: 'جارٍ كتابة الكلام… {percent}%',
  speechNoModel: 'يجب تنزيل نموذج الكلام لإنشاء ترجمة من الكلام.',
  speechGetFailed: 'تعذّر تنزيل نموذج الكلام. تحقّق من الاتصال بالإنترنت وحاول مجددًا.',
  speechFailed: 'تعذّرت كتابة الكلام. حاول مجددًا.',
  speechStopped: 'توقفت كتابة الكلام.',
} satisfies Record<keyof typeof zh, string>
