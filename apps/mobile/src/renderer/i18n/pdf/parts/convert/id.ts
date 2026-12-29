import type { zh } from './zh'

export const id = {
  pdfConvertMenu: 'Ubah ke Word, Excel, atau gambar',
  pdfConvertTitle: 'Ubah ke format lain',
  pdfConvertFormat: 'Format',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Gambar',
  pdfConvertText: 'Teks',
  pdfConvertPages: 'Halaman',
  pdfConvertAllPages: 'Semua',
  pdfConvertThisPage: 'Halaman ini',
  pdfConvertSomePages: 'Pilih',
  pdfConvertNote:
    'Diubah di perangkat ini dan tidak dikirim ke mana pun. Berkas asli tetap sama dan berkas baru dibuat. Halaman yang rumit mungkin terlihat berbeda.',
  pdfConvertMarks:
    'Tulisan tangan, sorotan, kotak teks, gambar yang ditambahkan, dan sejenisnya tidak ikut pada halaman yang dipindahkan sebagai teks. Agar tetap ada, ubah ke gambar.',
  pdfConvertTape: 'Teks yang ditutup selotip dapat dibaca di file baru.',
  pdfConvertMemos: 'Isi memo tidak ikut di file baru.',
  pdfConvertMakeWord: 'Buat berkas Word',
  pdfConvertMakeExcel: 'Buat berkas Excel',
  pdfConvertMakePicture: 'Buat berkas gambar',
  pdfConvertMakeText: 'Buat berkas teks',
  pdfConvertNoText: 'Halaman ini hasil pindai tanpa teks. Kenali teksnya dulu, lalu ubah.',
  pdfConvertDenied: 'Dokumen ini tidak mengizinkan isinya disalin, jadi tidak dapat diubah.',
  pdfConvertAsPictures:
    'Halaman yang dimasukkan sebagai gambar karena teksnya tidak dapat dipindahkan: {pages}',
  pdfConvertLeftOut: 'Halaman yang tidak dapat diubah: {pages}',
  pdfConvertNoPassword: 'Berkas baru tidak memiliki kata sandi.',
} as const satisfies Record<keyof typeof zh, string>
