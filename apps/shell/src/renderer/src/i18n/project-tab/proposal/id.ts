import type { en } from './en'

export const id = {
  title: 'Ubah konten bersama',
  lead: 'Hanya yang dicentang yang berubah. Dokumen tetap seperti sekarang sampai Anda menyelaraskannya.',
  isNew: 'Baru:',
  becomes: 'menjadi',
  from: 'Dibaca AI di {file}',
  changedSince: 'Nilai sekarang berubah setelah usulan ini dibuat.',
  goneSince: 'Item ini dihapus dari konten bersama setelah diusulkan. Item akan ditambahkan lagi.',
  apply: 'Ubah dan lihat tempat yang perlu diselaraskan',
  add: 'Tambahkan ke konten bersama',
  dismiss: 'Abaikan',

  applied: 'Diterapkan',
  dismissed: 'Diabaikan',
  leftOut: 'Tidak disertakan',
  tickedOnly: 'Hanya yang dicentang yang diterapkan.',
  unknown: 'Usulan ini hanya dapat dilihat di PC tempat usulan dibuat.',
} satisfies Record<keyof typeof en, string>
