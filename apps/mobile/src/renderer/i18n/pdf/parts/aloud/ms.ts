import type { zh } from './zh'

export const ms = {
  pdfAloudMenu: 'Baca dengan kuat',
  pdfAloudPrevious: 'Ayat sebelumnya',
  pdfAloudNext: 'Ayat seterusnya',
  pdfAloudPlay: 'Baca',
  pdfAloudPause: 'Jeda',
  pdfAloudVoice: 'Suara',
  pdfAloudVoiceNumber: 'Suara {language} {n}',
  pdfAloudClose: 'Tutup bacaan',
  pdfAloudNoText: 'Tiada teks untuk dibaca.',
  pdfAloudNoVoice:
    'Tiada suara {language} untuk membaca. Muat turun dalam tetapan telefon di bahagian teks ke pertuturan.',
  pdfAloudNoEngine: 'Telefon ini tiada ciri teks ke pertuturan. Semak tetapan telefon.',
  pdfAloudRecording: 'Tidak boleh membaca semasa merakam.',
  pdfAloudFailed: 'Gagal membaca. Cuba lagi.',
} as const satisfies Record<keyof typeof zh, string>
