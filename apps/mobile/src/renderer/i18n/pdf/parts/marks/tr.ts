import type { zh } from './zh'

export const tr = {
  pdfMarksTitle: 'İçindekiler ve yer imleri',
  pdfMarksPages: 'Sayfalar',
  pdfMarksContents: 'İçindekiler',
  pdfMarksBookmarks: 'Yer imleri',
  pdfMarksToggle: 'Bu sayfaya yer imi',
  pdfMarksAdd: 'Buraya yer imi ekle',
  pdfMarksNone: 'Henüz yer imi yok',
  pdfMarksReading: 'Yer imleri okunuyor…',
  pdfMarksReadFailed: 'Bu dosyanın yer imleri okunamadı',
  pdfMarksName: 'Ad',
  pdfMarksMore: '{title} için diğer seçenekler',
  pdfMarksEdit: 'İçindekileri düzenle',
  pdfMarksAddHere: 'Bu sayfayı içindekilere ekle',
  pdfMarksPointHere: 'Bu sayfayı göstersin',
  pdfMarksDeeper: 'Bir düzey içeri',
  pdfMarksHigher: 'Bir düzey dışarı',
  pdfMarksInsertBelow: 'Altına ekle',
  pdfMarksMove: '{title} taşı',
  pdfMarksFixed:
    'Bu içindekiler düzenlenemez: bazı girdiler bir web adresi açıyor veya başka bir işlem yapıyor',
} as const satisfies Record<keyof typeof zh, string>
