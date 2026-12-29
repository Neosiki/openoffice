import type { zh } from './zh'

export const it = {
  pdfRecordTool: 'Registra',
  pdfRecordHint: 'Ciò che scrivi conserva il suo momento',
  pdfRecordPause: 'Pausa',
  pdfRecordFinish: 'Termina',
  pdfRecordBusy: 'È in corso la registrazione di una nota vocale. Termina prima quella.',
  pdfRecordAdded: 'La registrazione è nel documento · {time}, {size}',
  pdfRecordFailed:
    'Non è stato possibile inserire la registrazione nel documento. Si trova in “Registrazioni non salvate” nella schermata iniziale.',
  pdfRecordListen: 'Ascolta la registrazione',
  pdfRecordList: 'Registrazioni',
  pdfRecordMore: 'Altro per {name}',
  pdfRecordDeleted: 'Registrazione eliminata. Quando salvi, il suono sparisce anche dal file.',
} as const satisfies Record<keyof typeof zh, string>
