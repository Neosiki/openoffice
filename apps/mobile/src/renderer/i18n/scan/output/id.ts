import type { zh } from './zh'

export const id = {
  scanPaperLabel: 'Ukuran kertas',
  scanPaperImageSize: 'Ukuran gambar',
  scanQualityLabel: 'Kualitas',
  scanQualityOriginal: 'Asli',
  scanQualityBalanced: 'Seimbang',
  scanQualityCompact: 'Kecil',
  scanRecentNamesLabel: 'Nama terbaru',
  scanCopyAllText: 'Salin semua teks',
  scanCopiedTextToast: 'Teks dari semua halaman telah disalin.',
  scanAskAi: 'Tanya AI',
  scanDeleteAfterExportConfirm: 'Ekspor selesai. Hapus bundel ini?',
  scanDeleteAfterExportDelete: 'Hapus',
  scanDeleteAfterExportKeep: 'Simpan',
  scanErrStorageFull: 'Ruang penyimpanan tidak cukup. Bundel Anda tetap tersimpan.',
  scanErrCopyFailed: 'Tidak dapat menyalin teks.',
  scanMakeFile: 'Buat file',
  scanSizeAbout: 'Sekitar {size}',
  scanResultKeep: 'Belum disimpan. Simpan atau bagikan agar file tetap ada.',
  scanOcrModelLoading: 'Mengunduh model pengenalan teks. Tetap online dan coba lagi sebentar lagi.',
} as const satisfies Record<keyof typeof zh, string>
