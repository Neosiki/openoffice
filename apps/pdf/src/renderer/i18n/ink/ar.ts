import type { zh } from './zh'

export const ar = {
  inkPen: 'قلم',
  inkPenHint:
    'اكتب بالقلم. اختر قلم الحبر أو القلم الجاف والسُمك واللون من ▾. يتبع قلم الحبر ضغط لوح القلم',
  inkPenMenu: 'نوع القلم وسُمكه ولونه',
  inkFountain: 'قلم حبر',
  inkBallpoint: 'قلم جاف',
  inkKind: 'النوع',
  inkWidth: 'السُمك',
  inkColor: 'اللون',
  inkHighlighter: 'قلم تمييز يدوي',
  inkHighlighterHint:
    'ارسم باليد خطًا شبه شفاف لا يلتصق بالنص. توقّف لحظة في النهاية ليصبح مستقيمًا. انقر بزر الماوس الأيمن لاختيار اللون والسُمك',
  inkTextBox: 'مربع نص تعليق',
  inkTextBoxHint: 'يضيف النص كمربع نص تعليق. تعرضه تطبيقات PDF الأخرى كتعليق، ولا يتغير نص المستند',
  inkEraser: 'ممحاة',
  inkEraserHint:
    'ممحاة — تمحو أيضًا الكتابة والأشكال والتمييز المحفوظة. لا تمحو التوقيعات ولا التمييز المرفق بملاحظة',
  inkTextPlaceholder: 'اكتب النص',
  inkTextDone: 'تم',
  inkTextBold: 'غامق',
  inkTextFont: 'الخط',
  inkTextSize: 'حجم الخط',
  inkTextColor: 'لون النص',
  inkSelectSaved: 'انقر للتحديد',
  inkTextUndrawable: 'يفتقد هذا الخط بعض الأحرف. اختر خطًا آخر أو احذف تلك الأحرف.',
  inkRedrawOthers: 'ستبدو الكتابة اليدوية من تطبيقات أخرى مختلفة قليلًا.',
  inkMemoSkip: 'لحذف تمييز مرفق بملاحظة، انقر عليه ثم احذفه.',
  inkRewriteSkipped: 'تعذّر حفظ تعديلات الكتابة في الصفحة {pages} وبقيت كما كانت',
  inkTextBoxSkipped: 'تعذّر حفظ مربعات نص التعليقات في الصفحة {pages}',
  inkMarginSkipped: 'تعذّر حفظ تغييرات الهوامش في الصفحة {pages}',
  inkMoveSkipped: 'تعذّر حفظ نقل التعليقات في الصفحة {pages}',
} satisfies Record<keyof typeof zh, string>
