import type { zh } from './zh'

export const ms = {
  pdfMarksTitle: 'Kandungan dan penanda halaman',
  pdfMarksPages: 'Halaman',
  pdfMarksContents: 'Kandungan',
  pdfMarksBookmarks: 'Penanda halaman',
  pdfMarksToggle: 'Penanda pada halaman ini',
  pdfMarksAdd: 'Tambah penanda di sini',
  pdfMarksNone: 'Belum ada penanda',
  pdfMarksReading: 'Membaca penanda…',
  pdfMarksReadFailed: 'Penanda fail ini tidak dapat dibaca',
  pdfMarksName: 'Nama',
  pdfMarksMore: 'Pilihan lain untuk {title}',
  pdfMarksEdit: 'Edit kandungan',
  pdfMarksAddHere: 'Tambah halaman ini ke kandungan',
  pdfMarksPointHere: 'Tuju ke halaman ini',
  pdfMarksDeeper: 'Masuk satu aras',
  pdfMarksHigher: 'Keluar satu aras',
  pdfMarksInsertBelow: 'Sisip di bawah',
  pdfMarksMove: 'Alih {title}',
  pdfMarksFixed:
    'Kandungan ini tidak boleh diedit: sesetengah entri membuka alamat web atau melakukan tindakan lain',
} as const satisfies Record<keyof typeof zh, string>
