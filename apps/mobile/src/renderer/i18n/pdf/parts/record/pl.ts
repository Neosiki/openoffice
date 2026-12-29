import type { zh } from './zh'

export const pl = {
  pdfRecordTool: 'Nagraj',
  pdfRecordHint: 'Pismo zachowuje chwilę, w której powstało',
  pdfRecordPause: 'Wstrzymaj',
  pdfRecordFinish: 'Zakończ',
  pdfRecordBusy: 'Trwa nagrywanie notatki głosowej. Najpierw zakończ tamto nagranie.',
  pdfRecordAdded: 'Nagranie jest w dokumencie · {time}, {size}',
  pdfRecordFailed:
    'Nie udało się dodać nagrania do dokumentu. Jest na ekranie głównym w „Niezapisane nagrania”.',
  pdfRecordListen: 'Posłuchaj nagrania',
  pdfRecordList: 'Nagrania',
  pdfRecordMore: 'Więcej dla {name}',
  pdfRecordDeleted: 'Nagranie usunięte. Po zapisaniu dźwięk zniknie też z pliku.',
} as const satisfies Record<keyof typeof zh, string>
