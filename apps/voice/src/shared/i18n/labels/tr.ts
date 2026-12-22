import type { zh } from './zh'

export const tr = {
  speaker: 'Konuşan {n}',
  minutes: '{minutes} dk',
  seconds: '{seconds} sn',
  items: 'İşaretler ve kısa notlar',
  mark: 'İşaret',
  missing: '{length} eksik',
  missingWhy: '{length} eksik ({why})',
  append: 'sonradan kaydedildi',
  pause: 'duraklatıldı',
  call: 'arama',
  microphone: 'mikrofon yok',
  sleep: 'bilgisayar uykuda',
  recorder: 'kayıt hatası',
  system: 'sistem',
  memo: 'Kısa not',
} satisfies Record<keyof typeof zh, string>
