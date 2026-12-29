import type { en } from './en'

export const id = {
  title: 'Nilai yang berulang di dokumen',
  titleCount: 'Nilai yang berulang di dokumen: {count}',
  lead: 'Masukkan ke konten bersama, dan saat Anda mengubah salah satunya, aplikasi akan mencari tempat yang perlu diselaraskan. Nilai ini ditemukan di PC ini.',
  reading: 'Memeriksa dokumen…',
  none: 'Tidak ada nilai lain yang berulang di beberapa dokumen.',
  take: 'Masukkan “{name}”',
  name: 'Nama untuk {value}',
  used: '{documents} dokumen, {places} tempat',
  link: 'Sama dengan “{label}” di {file}. Tautkan keduanya, dan aplikasi memberi tahu saat sel itu berubah.',
  dismiss: 'Jangan tampilkan lagi',
  dismissed: '“{name}” tidak akan ditampilkan lagi.',
  more: 'Tampilkan {count} lagi',
  textHint: 'Teks seperti nama tempat dapat Anda tambahkan sendiri.',
  cancel: 'Batal',
  add: 'Tambah {count} nilai',
} satisfies Record<keyof typeof en, string>
