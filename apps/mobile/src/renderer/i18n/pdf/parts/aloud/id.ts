import type { zh } from './zh'

export const id = {
  pdfAloudMenu: 'Bacakan',
  pdfAloudPrevious: 'Kalimat sebelumnya',
  pdfAloudNext: 'Kalimat berikutnya',
  pdfAloudPlay: 'Bacakan',
  pdfAloudPause: 'Jeda',
  pdfAloudVoice: 'Suara',
  pdfAloudVoiceNumber: 'Suara {language} {n}',
  pdfAloudClose: 'Tutup pembacaan',
  pdfAloudNoText: 'Tidak ada teks untuk dibacakan.',
  pdfAloudNoVoice:
    'Tidak ada suara {language} untuk membacakan. Unduh di setelan ponsel pada bagian text-to-speech.',
  pdfAloudNoEngine: 'Ponsel ini tidak memiliki fitur text-to-speech. Periksa setelan ponsel.',
  pdfAloudRecording: 'Tidak dapat membacakan saat merekam.',
  pdfAloudFailed: 'Gagal membacakan. Coba lagi.',
} as const satisfies Record<keyof typeof zh, string>
