import type { en } from './en'

export const ms = {
  title: 'Nilai yang berulang dalam dokumen',
  titleCount: 'Nilai yang berulang dalam dokumen: {count}',
  lead: 'Masukkannya ke dalam kandungan bersama, dan apabila anda menukar salah satunya, aplikasi akan mencari tempat yang perlu diselaraskan. Nilai ini ditemui pada PC ini.',
  reading: 'Meneliti dokumen…',
  none: 'Tiada nilai lain yang berulang dalam beberapa dokumen.',
  take: 'Masukkan “{name}”',
  name: 'Nama untuk {value}',
  used: '{documents} dokumen, {places} tempat',
  link: 'Sama dengan “{label}” dalam {file}. Pautkannya, dan aplikasi akan memberitahu apabila sel itu berubah.',
  dismiss: 'Jangan tunjukkan lagi',
  dismissed: '“{name}” tidak akan ditunjukkan lagi.',
  more: 'Tunjukkan {count} lagi',
  textHint: 'Teks seperti nama tempat boleh anda tambah sendiri.',
  cancel: 'Batal',
  add: 'Tambah {count} nilai',
} satisfies Record<keyof typeof en, string>
