import type { zh } from './zh'

export const ms = {
  scanHomeActionDocument: 'Dokumen',
  scanHomeActionBook: 'Buku',
  scanHomeActionPhotos: 'Import daripada foto',
  scanHomeDraftsHeading: 'Imbasan dalam proses',
  scanHomeDraftPages: '{n} halaman',
  scanHomeDraftExported: 'Dieksport',
  scanHomeDraftMenu: 'Menu untuk {name}',
  scanHomeDraftDelete: 'Padam',
  scanHomeDraftDeleteConfirm: 'Padam "{name}" secara kekal? Tindakan ini tidak boleh dibuat asal.',
  scanHomeDraftDeletedToast: 'Himpunan imbasan dipadam.',
  scanHomeMlKitDeclinedHint:
    'Notis pengimbas Google ditolak: Dokumen mengimport foto dan pengecaman teks dimatikan.',
  scanStorageTitle: 'Imbasan dalam proses',
  scanStorageSummary: '{count} himpunan · {size}',
  scanStorageDeleteAll: 'Padam semua',
  scanStorageDeleteAllAria: 'Padam semua imbasan dalam proses',
  scanStorageDeleteAllTitle: 'Padam semua imbasan dalam proses?',
  scanStorageDeleteAllBody:
    'Memadam secara kekal {count} himpunan imbasan tersimpan ({size}). Tindakan ini tidak boleh dibuat asal.',
  scanShortcutDisabledToast: 'Hidupkan Alat PDF dalam Tetapan untuk menggunakan imbasan dokumen.',
  scanHomeDraftDeleteBusy:
    'Himpunan imbasan yang sedang dibuka atau merakam tidak boleh dipadamkan.',
  scanStorageDeleteAllPartial:
    '{size} dikosongkan. {remaining} himpunan yang sedang digunakan dikekalkan.',
  scanStorageDeleteAllBusy:
    'Tidak dapat memadamkan {remaining} himpunan imbasan yang sedang digunakan.',
  scanHomeNewHeading: 'Imbasan baharu',
  scanHomeActionDocumentDesc: 'Tangkap halaman kertas satu demi satu',
  scanHomeActionBookDesc: 'Memisahkan dua halaman dan meratakan lengkungan',
  scanHomeActionPhotosDesc: 'Pilih beberapa gambar daripada galeri',
  scanHomeKeepHint:
    'Halaman yang diimbas kekal pada peranti ini sebagai berkas, jadi anda boleh menutup dan menyambung kemudian.',
  scanHomeDraftPageOne: '1 halaman',
  scanRecovered: 'Aplikasi tertutup semasa mengimbas. Halaman yang disimpan dalam "{name}": {n}.',
  scanRecoveredInsert:
    'Aplikasi tertutup sebelum halaman disisipkan ke dalam PDF. Halaman yang disimpan dalam "{name}": {n}.',
  scanRecoveredUnread: 'Halaman yang tidak dapat dibaca: {n}.',
} as const satisfies Record<keyof typeof zh, string>
