import type { en } from './en'

export const id = {
  title: 'Tempat yang diubah di {name}',
  titleCount: 'Tempat yang diubah di {name}: {count}',
  lead: 'Aplikasi menyimpan salinan dari sebelum setiap perubahan, jadi Anda dapat mengembalikannya bahkan setelah menutup dokumen. “Selesai memeriksa” menghapus salinan itu. Setelah 30 hari, salinan tetap dihapus.',
  reading: 'Membaca tempat yang diubah…',
  none: 'Tidak ada tempat yang diubah untuk diperiksa.',
  changedTo: 'diubah menjadi',

  revertNote: 'Nilai di konten bersama tetap.',
  openNote:
    'Dokumen ini sedang terbuka. Dokumen akan dibuka ulang, sehingga riwayat urungkan dan teks yang sedang Anda ketik di panel AI akan hilang.',
  openNoteNoAi:
    'Dokumen ini sedang terbuka. Dokumen akan dibuka ulang, sehingga riwayat urungkan akan hilang.',
  revert: 'Kembalikan',
  ask: 'Yang diedit setelah itu juga akan hilang.',
  askNo: 'Batal',
  reverted: 'Dokumen kembali seperti sebelum diubah.',
  revertedAt: 'Dikembalikan: {when}.',
  undo: 'Urungkan pengembalian',
  undone: 'Perubahan ada lagi di dokumen.',
  stuck:
    'File sudah diubah, tetapi tab yang terbuka masih menampilkan teks lama. Tutup lalu buka kembali.',

  gone: 'File tidak ditemukan. Mungkin namanya sudah diganti. Anda dapat menyimpan salinan dari sebelum perubahan terakhir.',
  exportCopy: 'Simpan salinan sebagai…',
  exportFailed:
    'Tidak dapat menyimpan di sana. Pilih nama lain, dan bukan file yang sedang terbuka.',

  notReverted: 'Tidak dapat mengembalikannya.',
  notUndone: 'Tidak dapat mengurungkannya.',
  whyPassword: 'Dokumen ini memiliki kata sandi, jadi tidak dapat dikembalikan.',
  whyNoCopy: 'Salinannya tidak dapat dibaca atau dibuat.',
  whyChangedSince: 'Sementara itu dokumen disimpan. Lihat dulu lalu coba lagi.',
  nothing: 'Tidak ada lagi yang bisa dikembalikan.',

  confirm: 'Selesai memeriksa',
} satisfies Record<keyof typeof en, string>
