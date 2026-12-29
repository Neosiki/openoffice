import type { en } from './en'

export const ms = {
  changed: 'Anda menukar “{name}” kepada {value}.',
  changedMore: 'Anda menukar “{name}” kepada {value} dan {count} nilai lagi.',
  left: 'Dalam “{project}”, {documents} dokumen lain masih mengandungi kandungan lama di {places} tempat.',
  linkDiffers: 'Ia tidak sama dengan “{label}” dalam {file}.',
  linkDiffersFile: 'Ia tidak sama dengan yang ada dalam {file}.',
  align: 'Lihat tempat yang perlu diselaraskan',
  keep: 'Hanya dalam dokumen ini',
  openFile: 'Buka {file}',
  close: 'Tutup',
  line: 'Kandungan bersama yang diubah dalam dokumen ini',
  reach: 'Tekan {key} untuk pergi ke mesej ini.',
} satisfies Record<keyof typeof en, string>
