import type { zh } from './zh'

export const tr = {
  scanBookTabSource: 'Kitap',
  scanBookKindLabel: 'İşleme türü',
  scanBookKindDocument: 'Belge',
  scanBookKindBook: 'Kitap',
  scanBookLayoutLabel: 'Sayfa düzeni',
  scanBookLayoutSingle: 'Tek sayfa',
  scanBookLayoutSpread: 'İki sayfa',
  scanBookOrderLabel: 'Sayfa sırası',
  scanBookOrderLeftFirst: 'Önce sol',
  scanBookOrderRightFirst: 'Önce sağ',
  scanBookFingerTitle: 'Parmak silme',
  scanBookFingerHint: 'Sayfa kenarlarını tutan parmakları temizler.',
  scanBookSplitHandleTop: 'Üst ayırma çizgisi tutamacı',
  scanBookSplitHandleCenter: 'Orta ayırma çizgisi tutamacı',
  scanBookSplitHandleBottom: 'Alt ayırma çizgisi tutamacı',
  scanBookErrPermissionDenied:
    'Kamera izni gerekiyor. Lütfen cihaz ayarlarından kamera erişimine izin verin.',
  scanBookScope: 'Bu fotoğraftan çıkan {a}. ve {b}. sayfalara uygulanır.',
  scanBookApply: 'Uygula',
  scanSplitCenter: 'Çizgiyi ortala',
} as const satisfies Record<keyof typeof zh, string>
