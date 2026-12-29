import type { zh } from './zh'

export const id = {
  pdfWordsTurn: 'Ubah menjadi teks',
  pdfWordsToText: 'Jadi teks',
  pdfWordsCorrect: 'Huruf yang salah dapat diperbaiki di sini.',
  pdfWordsNothing: 'Tulisan tidak terbaca. Anda dapat mengetiknya sendiri.',
  pdfWordsBox: 'Ubah menjadi kotak teks',
  pdfWordsCopy: 'Salin teksnya saja',
  pdfWordsCopied: 'Teks disalin',
  pdfWordsCopyFailed: 'Teks tidak dapat disalin',
  pdfWordsReading: 'Membaca tulisan tangan',
  pdfWordsReadFailed: 'Tulisan tangan tidak dapat dibaca. Coba lagi.',
  pdfWordsTitle: 'Pengenalan tulisan tangan',
  pdfWordsAbout:
    'Untuk mengubah tulisan tangan menjadi teks atau mencarinya, data pengenalan (sekitar 20MB) perlu diunduh satu kali. Setelah itu dapat dipakai tanpa internet.',
  pdfWordsStays: 'Tulisan Anda hanya dibaca di perangkat ini dan tidak dikirim ke luar.',
  pdfWordsMlKit:
    'Di Android, Google ML Kit mengirim metrik penggunaan seperti informasi perangkat, versi aplikasi, dan kode kesalahan ke Google.',
  pdfWordsWifi: 'Unduh hanya lewat Wi‑Fi',
  pdfWordsGet: 'Unduh',
  pdfWordsGetting: 'Mengunduh data pengenalan',
  pdfWordsGettingOn: 'Unduhan tetap berjalan meskipun ini ditutup.',
  pdfWordsReady: 'Data pengenalan tulisan tangan sudah diunduh',
  pdfWordsOffline: 'Tidak ada koneksi internet. Sambungkan lalu unduh lagi.',
  pdfWordsNoWifi:
    'Tidak ada Wi‑Fi. Sambungkan ke Wi‑Fi atau matikan sakelar di atas, lalu unduh lagi.',
  pdfWordsNoSpace: 'Penyimpanan tidak cukup. Kosongkan ruang lalu unduh lagi.',
  pdfWordsNotHere: 'Perangkat ini tidak dapat membaca tulisan tangan.',
  pdfWordsFailed: 'Data pengenalan tidak dapat diunduh. Coba lagi sebentar lagi.',
  pdfWordsFind: 'Cari tulisan tangan juga',
  pdfWordsFindClose: 'Jangan tawarkan pencarian tulisan tangan',
  pdfWordsHit: 'Tulisan tangan',
} as const satisfies Record<keyof typeof zh, string>
