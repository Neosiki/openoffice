import type { zh } from './zh'

export const id = {
  pdfRecordTool: 'Rekam',
  pdfRecordHint: 'Tulisan Anda disimpan bersama waktunya',
  pdfRecordPause: 'Jeda',
  pdfRecordFinish: 'Selesai',
  pdfRecordBusy: 'Catatan suara sedang direkam. Akhiri dulu rekaman itu.',
  pdfRecordAdded: 'Rekaman sudah masuk ke dokumen · {time}, {size}',
  pdfRecordFailed:
    'Rekaman tidak dapat dimasukkan ke dokumen. Rekaman masih ada di “Rekaman belum disimpan” di beranda.',
  pdfRecordListen: 'Dengarkan rekaman',
  pdfRecordList: 'Daftar rekaman',
  pdfRecordMore: 'Lainnya untuk {name}',
  pdfRecordDeleted: 'Rekaman dihapus. Setelah disimpan, suaranya juga hilang dari file.',
} as const satisfies Record<keyof typeof zh, string>
