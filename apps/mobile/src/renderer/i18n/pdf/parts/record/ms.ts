import type { zh } from './zh'

export const ms = {
  pdfRecordTool: 'Rakam',
  pdfRecordHint: 'Tulisan anda disimpan bersama masanya',
  pdfRecordPause: 'Jeda',
  pdfRecordFinish: 'Tamat',
  pdfRecordBusy: 'Nota suara sedang dirakam. Tamatkan rakaman itu dahulu.',
  pdfRecordAdded: 'Rakaman sudah dimasukkan ke dalam dokumen · {time}, {size}',
  pdfRecordFailed:
    'Rakaman tidak dapat dimasukkan ke dalam dokumen. Ia masih ada di “Rakaman belum disimpan” di skrin utama.',
  pdfRecordListen: 'Dengar rakaman',
  pdfRecordList: 'Senarai rakaman',
  pdfRecordMore: 'Lagi untuk {name}',
  pdfRecordDeleted: 'Rakaman dipadam. Selepas disimpan, bunyinya turut hilang daripada fail.',
} as const satisfies Record<keyof typeof zh, string>
