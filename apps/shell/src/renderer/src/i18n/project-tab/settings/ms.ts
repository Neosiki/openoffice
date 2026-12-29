import type { en } from './en'

export const ms = {
  title: 'Tetapan',
  general: 'Umum',
  folder: 'Folder',
  switches: 'Yang dibaca dan diingati AI',
  gone: 'Projek ini tiada lagi dalam senarai. Anda boleh menambah foldernya semula di Laman utama, di bawah Projek.',
  list: 'Senarai projek',

  homeOld: '{count} tempat lama',
  homeToConfirm: '{count} dokumen perlu disemak',
} satisfies Record<keyof typeof en, string>
