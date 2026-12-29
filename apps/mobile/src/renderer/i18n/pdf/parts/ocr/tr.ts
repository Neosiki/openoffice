import type { zh } from './zh'

export const tr = {
  pdfOcrOffer: 'Taranmış sayfalar var',
  pdfOcrStart: 'Metni tanı',
  pdfOcrPreparing: 'Okunacak sayfalar aranıyor…',
  pdfOcrReading: 'Metin okunuyor… (sayfa {page}/{total})',
  pdfOcrStop: 'Durdur',
  pdfOcrStopped: '{total} sayfadan {done} tanesi okunduktan sonra durduruldu',
  pdfOcrResume: 'Devam et',
  pdfOcrRetry: 'Yeniden dene',
  pdfOcrProtected:
    'Parola korumalı bir belgede taranmış sayfalardaki metin tanınmaz. PDF araçlarındaki “{tool}” ile kilidi açılmış bir kopyada tanınabilir.',
  pdfOcrClose: 'Bildirimi kapat',
  pdfOcrMenu: 'Taranmış sayfalardaki metni tanı',
  pdfOcrDone: 'Tüm metin okundu. Artık arayabilir ve kopyalayabilirsiniz.',
  pdfOcrDoneFailed: 'Metin okundu, ancak bazı sayfalar okunamadı: {pages}',
  pdfOcrNoText: 'Taranmış sayfalarda metin bulunamadı.',
  pdfOcrAllText: 'Tanınacak başka sayfa yok.',
  pdfOcrNotSaved: 'Belge kaydedildi, ancak tanınan metin dosyaya eklenemedi.',
  pdfOcrGettingModel: 'Metin tanıma modeli hazırlanıyor (yalnızca ilk seferde)…',
} as const satisfies Record<keyof typeof zh, string>
