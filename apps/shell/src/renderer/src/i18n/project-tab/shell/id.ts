import type { en } from './en'

export const id = {
  settings: 'Pengaturan',
  back: 'Kembali ke daftar dokumen',
  readFailed: 'Tidak dapat membaca proyek ini.',
  tryAgain: 'Coba lagi',
  newer:
    'Konten bersama ini ditulis oleh versi GenOffice yang lebih baru. Di sini Anda hanya dapat melihatnya. Untuk mengubahnya, perbarui aplikasi.',
  unwritable:
    'Folder ini tidak bisa ditulisi, jadi konten bersama dan daftar dokumen tidak dapat diubah.',
  failedMissing: 'Tidak berhasil: item itu sudah tidak ada.',
  failedUnwritable: 'Tidak tersimpan: folder ini tidak bisa ditulisi.',
  failedNewer: 'Tidak tersimpan: konten bersama ditulis oleh versi GenOffice yang lebih baru.',
  failedFull: 'Tidak ada tempat lagi untuk konten bersama. Hapus sebagian dulu.',
  failed: 'Tidak berhasil. Coba lagi.',
} satisfies Record<keyof typeof en, string>
