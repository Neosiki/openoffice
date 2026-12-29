import type { zh } from './zh'

export const ms = {
  pdfOcrOffer: 'Ada halaman yang diimbas',
  pdfOcrStart: 'Kenal pasti teks',
  pdfOcrPreparing: 'Mencari halaman untuk dibaca…',
  pdfOcrReading: 'Membaca teks… (halaman {page} daripada {total})',
  pdfOcrStop: 'Henti',
  pdfOcrStopped: 'Berhenti selepas membaca {done} daripada {total} halaman',
  pdfOcrResume: 'Teruskan',
  pdfOcrRetry: 'Cuba lagi',
  pdfOcrProtected:
    'Teks pada halaman yang diimbas tidak dikenal pasti dalam dokumen yang dilindungi kata laluan. Ia boleh dibuat dalam salinan yang dibuka kuncinya dengan “{tool}” dalam alat PDF.',
  pdfOcrClose: 'Tutup makluman',
  pdfOcrMenu: 'Kenal pasti teks pada halaman yang diimbas',
  pdfOcrDone: 'Semua teks telah dibaca. Kini anda boleh mencari dan menyalinnya.',
  pdfOcrDoneFailed: 'Teks telah dibaca, tetapi sesetengah halaman tidak dapat dibaca: {pages}',
  pdfOcrNoText: 'Tiada teks ditemui pada halaman yang diimbas.',
  pdfOcrAllText: 'Tiada lagi halaman untuk dikenal pasti.',
  pdfOcrNotSaved:
    'Dokumen telah disimpan, tetapi teks yang dikenal pasti tidak dapat ditambah pada fail.',
  pdfOcrGettingModel: 'Menyediakan model pengecaman teks (sekali sahaja)…',
} as const satisfies Record<keyof typeof zh, string>
