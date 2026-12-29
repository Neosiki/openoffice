import type { zh } from './zh'

export const tr = {
  pdfAloudMenu: 'Sesli oku',
  pdfAloudPrevious: 'Önceki cümle',
  pdfAloudNext: 'Sonraki cümle',
  pdfAloudPlay: 'Oku',
  pdfAloudPause: 'Duraklat',
  pdfAloudVoice: 'Ses',
  pdfAloudVoiceNumber: '{language} sesi {n}',
  pdfAloudClose: 'Sesli okumayı kapat',
  pdfAloudNoText: 'Okunacak metin yok.',
  pdfAloudNoVoice:
    'Bu dil ({language}) için ses yok. Telefon ayarlarında metin okuma bölümünden indirin.',
  pdfAloudNoEngine: 'Bu telefonda metin okuma özelliği yok. Telefon ayarlarını kontrol edin.',
  pdfAloudRecording: 'Kayıt sırasında sesli okunamaz.',
  pdfAloudFailed: 'Sesli okunamadı. Yeniden deneyin.',
} as const satisfies Record<keyof typeof zh, string>
