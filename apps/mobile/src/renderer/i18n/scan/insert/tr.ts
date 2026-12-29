import type { zh } from './zh'

export const tr = {
  scanInsertEntry: 'Tara ve ekle',
  scanInsertTitle: 'Tara ve ekle',
  scanInsertStartHint:
    'Taranan sayfalar bu PDF’ye eklenir ve kapatıldığında geçici tarama silinir.',
  scanInsertPageSizeHint:
    'Eklenen sayfalar önceki sayfanın boyutuna uyar (başa eklendiğinde sonraki sayfanın).',
  scanInsertSheetCount: '{n} taranan sayfa ekle.',
  scanInsertSheetCountOne: '1 taranan sayfa ekle.',
  scanInsertPreparing: 'Taranan sayfalar hazırlanıyor…',
  scanInsertFailed: 'Taranan sayfalar eklenemedi.',
  scanInsertNext: 'Yerini seç',
  scanInsertDiscardConfirm: 'Taranan sayfalar silinsin mi?',
} as const satisfies Record<keyof typeof zh, string>
