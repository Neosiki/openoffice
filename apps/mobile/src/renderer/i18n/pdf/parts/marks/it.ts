import type { zh } from './zh'

export const it = {
  pdfMarksTitle: 'Indice e segnalibri',
  pdfMarksPages: 'Pagine',
  pdfMarksContents: 'Indice',
  pdfMarksBookmarks: 'Segnalibri',
  pdfMarksToggle: 'Segnalibro in questa pagina',
  pdfMarksAdd: 'Aggiungi segnalibro qui',
  pdfMarksNone: 'Ancora nessun segnalibro',
  pdfMarksReading: 'Lettura dei segnalibri…',
  pdfMarksReadFailed: 'Impossibile leggere i segnalibri di questo file',
  pdfMarksName: 'Nome',
  pdfMarksMore: 'Altro per {title}',
  pdfMarksEdit: 'Modifica indice',
  pdfMarksAddHere: 'Aggiungi questa pagina all’indice',
  pdfMarksPointHere: 'Punta a questa pagina',
  pdfMarksDeeper: 'Rientra di un livello',
  pdfMarksHigher: 'Sporgi di un livello',
  pdfMarksInsertBelow: 'Inserisci sotto',
  pdfMarksMove: 'Sposta {title}',
  pdfMarksFixed:
    'Questo indice non può essere modificato: alcune voci aprono un indirizzo web o eseguono un’altra azione',
} as const satisfies Record<keyof typeof zh, string>
