import type { zh } from './zh'

export const id = {
  pdfOcrOffer: 'Ada halaman hasil pindai',
  pdfOcrStart: 'Kenali teks',
  pdfOcrPreparing: 'Mencari halaman yang perlu dibaca…',
  pdfOcrReading: 'Membaca teks… (halaman {page} dari {total})',
  pdfOcrStop: 'Hentikan',
  pdfOcrStopped: 'Berhenti setelah membaca {done} dari {total} halaman',
  pdfOcrResume: 'Lanjutkan',
  pdfOcrRetry: 'Coba lagi',
  pdfOcrProtected:
    'Teks pada halaman hasil pindai tidak dikenali di dokumen yang dilindungi kata sandi. Ini bisa dilakukan di salinan yang dibuka dengan “{tool}” di alat PDF.',
  pdfOcrClose: 'Tutup pemberitahuan',
  pdfOcrMenu: 'Kenali teks pada halaman hasil pindai',
  pdfOcrDone: 'Semua teks sudah dibaca. Sekarang teks bisa dicari dan disalin.',
  pdfOcrDoneFailed: 'Teks sudah dibaca, tetapi beberapa halaman tidak dapat dibaca: {pages}',
  pdfOcrNoText: 'Tidak ada teks pada halaman hasil pindai.',
  pdfOcrAllText: 'Tidak ada lagi halaman yang perlu dikenali.',
  pdfOcrNotSaved: 'Dokumen tersimpan, tetapi teks yang dikenali tidak dapat ditambahkan ke file.',
  pdfOcrGettingModel: 'Menyiapkan model pengenalan teks (hanya sekali)…',
} as const satisfies Record<keyof typeof zh, string>
