import type { zh } from './zh'

export const ms = {
  scanBookTabSource: 'Buku',
  scanBookKindLabel: 'Jenis pemprosesan',
  scanBookKindDocument: 'Dokumen',
  scanBookKindBook: 'Buku',
  scanBookLayoutLabel: 'Susun atur halaman',
  scanBookLayoutSingle: 'Satu halaman',
  scanBookLayoutSpread: 'Dua halaman',
  scanBookOrderLabel: 'Susunan halaman',
  scanBookOrderLeftFirst: 'Kiri dahulu',
  scanBookOrderRightFirst: 'Kanan dahulu',
  scanBookFingerTitle: 'Buang jari',
  scanBookFingerHint: 'Membuang jari yang menahan bahagian tepi halaman.',
  scanBookSplitHandleTop: 'Pemegang atas garisan pemisah',
  scanBookSplitHandleCenter: 'Pemegang tengah garisan pemisah',
  scanBookSplitHandleBottom: 'Pemegang bawah garisan pemisah',
  scanBookErrPermissionDenied:
    'Kebenaran kamera diperlukan. Sila benarkan akses kamera dalam tetapan peranti.',
  scanBookScope: 'Digunakan pada halaman {a} dan {b} yang datang daripada foto ini.',
  scanBookApply: 'Gunakan',
  scanSplitCenter: 'Garisan ke tengah',
} as const satisfies Record<keyof typeof zh, string>
