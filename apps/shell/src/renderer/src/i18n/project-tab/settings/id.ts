import type { en } from './en'

export const id = {
  title: 'Pengaturan',
  general: 'Umum',
  folder: 'Folder',
  switches: 'Yang dibaca dan diingat AI',
  gone: 'Proyek ini sudah tidak ada di daftar. Anda dapat menambahkan foldernya lagi di Beranda, bagian Proyek.',
  list: 'Daftar proyek',

  homeOld: '{count} tempat lama',
  homeToConfirm: '{count} dokumen perlu diperiksa',
} satisfies Record<keyof typeof en, string>
