import type { en } from './en'

export const id = {
  changed: 'Anda mengubah “{name}” menjadi {value}.',
  changedMore: 'Anda mengubah “{name}” menjadi {value} dan {count} nilai lain.',
  left: 'Di “{project}”, {documents} dokumen lain masih memuat konten lama di {places} tempat.',
  linkDiffers: 'Ini berbeda dari “{label}” di {file}.',
  linkDiffersFile: 'Ini berbeda dari yang ada di {file}.',
  align: 'Lihat tempat yang perlu diselaraskan',
  keep: 'Hanya di dokumen ini',
  openFile: 'Buka {file}',
  close: 'Tutup',
  line: 'Konten bersama yang diubah di dokumen ini',
  reach: 'Tekan {key} untuk membuka pesan ini.',
} satisfies Record<keyof typeof en, string>
