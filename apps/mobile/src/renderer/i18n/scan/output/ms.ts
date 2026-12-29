import type { zh } from './zh'

export const ms = {
  scanPaperLabel: 'Saiz kertas',
  scanPaperImageSize: 'Saiz imej',
  scanQualityLabel: 'Kualiti',
  scanQualityOriginal: 'Asal',
  scanQualityBalanced: 'Seimbang',
  scanQualityCompact: 'Kecil',
  scanRecentNamesLabel: 'Nama terkini',
  scanCopyAllText: 'Salin semua teks',
  scanCopiedTextToast: 'Teks daripada semua halaman telah disalin.',
  scanAskAi: 'Tanya AI',
  scanDeleteAfterExportConfirm: 'Eksport selesai. Padam himpunan ini?',
  scanDeleteAfterExportDelete: 'Padam',
  scanDeleteAfterExportKeep: 'Simpan',
  scanErrStorageFull: 'Ruang storan tidak mencukupi. Himpunan anda masih disimpan.',
  scanErrCopyFailed: 'Tidak dapat menyalin teks.',
  scanMakeFile: 'Cipta fail',
  scanSizeAbout: 'Kira-kira {size}',
  scanResultKeep: 'Belum disimpan. Simpan atau kongsi untuk mengekalkan fail.',
  scanOcrModelLoading:
    'Memuat turun model pengecaman teks. Kekal dalam talian dan cuba lagi sebentar lagi.',
} as const satisfies Record<keyof typeof zh, string>
