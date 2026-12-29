import type { zh } from './zh'

export const id = {
  scanHomeActionDocument: 'Dokumen',
  scanHomeActionBook: 'Buku',
  scanHomeActionPhotos: 'Impor dari foto',
  scanHomeDraftsHeading: 'Pindaian berlangsung',
  scanHomeDraftPages: '{n} halaman',
  scanHomeDraftExported: 'Diekspor',
  scanHomeDraftMenu: 'Menu untuk {name}',
  scanHomeDraftDelete: 'Hapus',
  scanHomeDraftDeleteConfirm: 'Hapus permanen "{name}"? Tindakan ini tidak dapat dibatalkan.',
  scanHomeDraftDeletedToast: 'Bundel pindaian dihapus.',
  scanHomeMlKitDeclinedHint:
    'Pemberitahuan pemindai Google ditolak: Dokumen mengimpor foto dan pengenalan teks dimatikan.',
  scanStorageTitle: 'Pindaian berlangsung',
  scanStorageSummary: '{count} bundel · {size}',
  scanStorageDeleteAll: 'Hapus semua',
  scanStorageDeleteAllAria: 'Hapus semua pindaian berlangsung',
  scanStorageDeleteAllTitle: 'Hapus semua pindaian berlangsung?',
  scanStorageDeleteAllBody:
    'Menghapus permanen {count} bundel pindaian tersimpan ({size}). Tindakan ini tidak dapat dibatalkan.',
  scanShortcutDisabledToast: 'Aktifkan Alat PDF di Pengaturan untuk menggunakan pindai dokumen.',
  scanHomeDraftDeleteBusy: 'Bundel pindaian yang sedang dibuka atau merekam tidak dapat dihapus.',
  scanStorageDeleteAllPartial:
    '{size} dibebaskan. {remaining} bundel yang sedang dipakai tetap disimpan.',
  scanStorageDeleteAllBusy:
    'Tidak dapat menghapus {remaining} bundel pindaian yang sedang digunakan.',
  scanHomeNewHeading: 'Pindaian baru',
  scanHomeActionDocumentDesc: 'Potret halaman kertas satu per satu',
  scanHomeActionBookDesc: 'Memisahkan dua halaman dan meratakan lengkungan',
  scanHomeActionPhotosDesc: 'Pilih beberapa gambar dari galeri',
  scanHomeKeepHint:
    'Halaman yang dipindai tersimpan di perangkat ini sebagai bundel, jadi Anda bisa menutup dan melanjutkan nanti.',
  scanHomeDraftPageOne: '1 halaman',
  scanRecovered: 'Aplikasi tertutup saat memindai. Halaman yang disimpan di "{name}": {n}.',
  scanRecoveredInsert:
    'Aplikasi tertutup sebelum halaman disisipkan ke PDF. Halaman yang disimpan di "{name}": {n}.',
  scanRecoveredUnread: 'Halaman yang tidak dapat dibaca: {n}.',
} as const satisfies Record<keyof typeof zh, string>
