import type { zh } from './zh'

export const ms = {
  pdfWordsTurn: 'Tukar kepada teks',
  pdfWordsToText: 'Jadi teks',
  pdfWordsCorrect: 'Huruf yang salah boleh dibetulkan di sini.',
  pdfWordsNothing: 'Tulisan tidak dapat dibaca. Anda boleh menaipnya sendiri.',
  pdfWordsBox: 'Tukar kepada kotak teks',
  pdfWordsCopy: 'Salin teks sahaja',
  pdfWordsCopied: 'Teks disalin',
  pdfWordsCopyFailed: 'Teks tidak dapat disalin',
  pdfWordsReading: 'Membaca tulisan tangan',
  pdfWordsReadFailed: 'Tulisan tangan tidak dapat dibaca. Cuba lagi.',
  pdfWordsTitle: 'Pengecaman tulisan tangan',
  pdfWordsAbout:
    'Untuk menukar tulisan tangan kepada teks atau mencarinya, data pengecaman (kira-kira 20MB) perlu dimuat turun sekali. Selepas itu ia berfungsi tanpa internet.',
  pdfWordsStays: 'Tulisan anda dibaca dalam peranti ini sahaja dan tidak dihantar ke luar.',
  pdfWordsMlKit:
    'Pada Android, Google ML Kit menghantar metrik penggunaan seperti maklumat peranti, versi aplikasi dan kod ralat kepada Google.',
  pdfWordsWifi: 'Muat turun melalui Wi‑Fi sahaja',
  pdfWordsGet: 'Muat turun',
  pdfWordsGetting: 'Memuat turun data pengecaman',
  pdfWordsGettingOn: 'Muat turun diteruskan walaupun ini ditutup.',
  pdfWordsReady: 'Data pengecaman tulisan tangan telah dimuat turun',
  pdfWordsOffline: 'Tiada sambungan internet. Sambung dan muat turun semula.',
  pdfWordsNoWifi:
    'Tiada Wi‑Fi. Sambung ke Wi‑Fi atau matikan suis di atas, kemudian muat turun semula.',
  pdfWordsNoSpace: 'Storan tidak mencukupi. Kosongkan ruang dan muat turun semula.',
  pdfWordsNotHere: 'Peranti ini tidak dapat membaca tulisan tangan.',
  pdfWordsFailed: 'Data pengecaman tidak dapat dimuat turun. Cuba lagi sebentar lagi.',
  pdfWordsFind: 'Cari tulisan tangan juga',
  pdfWordsFindClose: 'Jangan cadangkan carian tulisan tangan',
  pdfWordsHit: 'Tulisan tangan',
} as const satisfies Record<keyof typeof zh, string>
