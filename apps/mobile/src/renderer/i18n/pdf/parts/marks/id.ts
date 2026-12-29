import type { zh } from './zh'

export const id = {
  pdfMarksTitle: 'Daftar isi dan markah',
  pdfMarksPages: 'Halaman',
  pdfMarksContents: 'Daftar isi',
  pdfMarksBookmarks: 'Markah',
  pdfMarksToggle: 'Markah di halaman ini',
  pdfMarksAdd: 'Tambah markah di sini',
  pdfMarksNone: 'Belum ada markah',
  pdfMarksReading: 'Membaca markah…',
  pdfMarksReadFailed: 'Markah berkas ini tidak dapat dibaca',
  pdfMarksName: 'Nama',
  pdfMarksMore: 'Opsi lain untuk {title}',
  pdfMarksEdit: 'Edit daftar isi',
  pdfMarksAddHere: 'Tambahkan halaman ini ke daftar isi',
  pdfMarksPointHere: 'Arahkan ke halaman ini',
  pdfMarksDeeper: 'Masuk satu tingkat',
  pdfMarksHigher: 'Keluar satu tingkat',
  pdfMarksInsertBelow: 'Sisipkan di bawah',
  pdfMarksMove: 'Pindahkan {title}',
  pdfMarksFixed:
    'Daftar isi ini tidak dapat diedit: beberapa entri membuka alamat web atau melakukan tindakan lain',
} as const satisfies Record<keyof typeof zh, string>
