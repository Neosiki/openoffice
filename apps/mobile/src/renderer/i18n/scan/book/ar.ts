import type { zh } from './zh'

export const ar = {
  scanBookTabSource: 'الكتاب',
  scanBookKindLabel: 'نوع المعالجة',
  scanBookKindDocument: 'مستند',
  scanBookKindBook: 'كتاب',
  scanBookLayoutLabel: 'تخطيط الصفحة',
  scanBookLayoutSingle: 'صفحة واحدة',
  scanBookLayoutSpread: 'صفحتان',
  scanBookOrderLabel: 'ترتيب الصفحتين',
  scanBookOrderLeftFirst: 'اليسار أولاً',
  scanBookOrderRightFirst: 'اليمين أولاً',
  scanBookFingerTitle: 'إزالة الأصابع',
  scanBookFingerHint: 'يزيل الأصابع التي تضغط على حواف الصفحة.',
  scanBookSplitHandleTop: 'المقبض العلوي لخط الفصل',
  scanBookSplitHandleCenter: 'المقبض الأوسط لخط الفصل',
  scanBookSplitHandleBottom: 'المقبض السفلي لخط الفصل',
  scanBookErrPermissionDenied: 'إذن الكاميرا مطلوب. يرجى السماح بالوصول في إعدادات الجهاز.',
  scanBookScope: 'يُطبَّق على الصفحتين {a} و{b} المأخوذتين من هذه الصورة.',
  scanBookApply: 'تطبيق',
  scanSplitCenter: 'توسيط الخط',
} as const satisfies Record<keyof typeof zh, string>
