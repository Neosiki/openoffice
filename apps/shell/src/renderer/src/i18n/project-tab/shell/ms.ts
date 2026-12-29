import type { en } from './en'

export const ms = {
  settings: 'Tetapan',
  back: 'Kembali ke senarai dokumen',
  readFailed: 'Tidak dapat membaca projek ini.',
  tryAgain: 'Cuba lagi',
  newer:
    'Kandungan bersama ini ditulis oleh versi GenOffice yang lebih baharu. Di sini anda hanya boleh melihatnya. Untuk mengubahnya, kemas kini aplikasi.',
  unwritable:
    'Folder ini tidak boleh ditulis, jadi kandungan bersama dan senarai dokumen tidak dapat diubah.',
  failedMissing: 'Tidak berjaya: item itu sudah tiada.',
  failedUnwritable: 'Tidak disimpan: folder ini tidak boleh ditulis.',
  failedNewer: 'Tidak disimpan: kandungan bersama ditulis oleh versi GenOffice yang lebih baharu.',
  failedFull: 'Tiada ruang lagi untuk kandungan bersama. Buang sebahagiannya dahulu.',
  failed: 'Tidak berjaya. Cuba lagi.',
} satisfies Record<keyof typeof en, string>
