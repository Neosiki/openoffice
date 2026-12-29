import type { zh } from './zh'

export const de = {
  pdfRecordTool: 'Aufnehmen',
  pdfRecordHint: 'Geschriebenes behält seinen Zeitpunkt',
  pdfRecordPause: 'Pause',
  pdfRecordFinish: 'Beenden',
  pdfRecordBusy: 'Gerade wird eine Sprachnotiz aufgenommen. Beenden Sie zuerst diese Aufnahme.',
  pdfRecordAdded: 'Die Aufnahme ist im Dokument · {time}, {size}',
  pdfRecordFailed:
    'Die Aufnahme konnte nicht ins Dokument übernommen werden. Sie liegt auf der Startseite unter „Nicht gespeicherte Aufnahmen“.',
  pdfRecordListen: 'Aufnahme anhören',
  pdfRecordList: 'Aufnahmen',
  pdfRecordMore: 'Mehr zu {name}',
  pdfRecordDeleted:
    'Die Aufnahme ist gelöscht. Nach dem Speichern ist der Ton auch aus der Datei verschwunden.',
} as const satisfies Record<keyof typeof zh, string>
