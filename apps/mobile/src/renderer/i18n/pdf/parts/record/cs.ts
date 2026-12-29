import type { zh } from './zh'

export const cs = {
  pdfRecordTool: 'Nahrát',
  pdfRecordHint: 'K tomu, co píšete, se uloží čas',
  pdfRecordPause: 'Pozastavit',
  pdfRecordFinish: 'Ukončit',
  pdfRecordBusy: 'Právě se nahrává hlasová poznámka. Nejdřív to nahrávání ukončete.',
  pdfRecordAdded: 'Nahrávka je v dokumentu · {time}, {size}',
  pdfRecordFailed:
    'Nahrávku se nepodařilo vložit do dokumentu. Je na domovské obrazovce v „Neuložené nahrávky“.',
  pdfRecordListen: 'Poslechnout nahrávku',
  pdfRecordList: 'Nahrávky',
  pdfRecordMore: 'Další možnosti pro {name}',
  pdfRecordDeleted: 'Nahrávka je smazaná. Po uložení zmizí zvuk i ze souboru.',
} as const satisfies Record<keyof typeof zh, string>
