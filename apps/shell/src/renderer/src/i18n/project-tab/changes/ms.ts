import type { en } from './en'

export const ms = {
  title: 'Tempat yang diubah dalam {name}',
  titleCount: 'Tempat yang diubah dalam {name}: {count}',
  lead: 'Aplikasi menyimpan salinan sebelum setiap perubahan, jadi anda boleh mengembalikannya walaupun selepas menutup dokumen. “Selesai menyemak” memadam salinan itu. Selepas 30 hari, salinan tetap dipadam.',
  reading: 'Membaca tempat yang diubah…',
  none: 'Tiada tempat yang diubah untuk disemak.',
  changedTo: 'diubah kepada',

  revertNote: 'Nilai dalam kandungan bersama kekal.',
  openNote:
    'Dokumen ini sedang terbuka. Dokumen akan dibuka semula, jadi sejarah buat asal dan teks yang sedang anda taip dalam panel AI akan hilang.',
  openNoteNoAi:
    'Dokumen ini sedang terbuka. Dokumen akan dibuka semula, jadi sejarah buat asal akan hilang.',
  revert: 'Kembalikan',
  ask: 'Yang disunting selepas itu juga akan hilang.',
  askNo: 'Batal',
  reverted: 'Dokumen kembali seperti sebelum diubah.',
  revertedAt: 'Dikembalikan: {when}.',
  undo: 'Buat asal pengembalian',
  undone: 'Perubahan ada semula dalam dokumen.',
  stuck:
    'Fail telah diubah, tetapi tab yang terbuka masih menunjukkan teks lama. Tutup dan buka semula.',

  gone: 'Fail tidak ditemui. Mungkin namanya telah ditukar. Anda boleh menyimpan salinan sebelum perubahan terakhir.',
  exportCopy: 'Simpan salinan sebagai…',
  exportFailed:
    'Tidak dapat menyimpan di situ. Pilih nama lain, dan bukan fail yang sedang terbuka.',

  notReverted: 'Tidak dapat mengembalikannya.',
  notUndone: 'Tidak dapat membuat asal perkara itu.',
  whyPassword: 'Dokumen ini mempunyai kata laluan, jadi ia tidak dapat dikembalikan.',
  whyNoCopy: 'Salinan tidak dapat dibaca atau dibuat.',
  whyChangedSince: 'Dokumen disimpan sementara itu. Lihat dahulu dan cuba lagi.',
  nothing: 'Tiada apa-apa lagi untuk dikembalikan.',

  confirm: 'Selesai menyemak',
} satisfies Record<keyof typeof en, string>
