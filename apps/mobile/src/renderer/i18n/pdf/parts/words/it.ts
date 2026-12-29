import type { zh } from './zh'

export const it = {
  pdfWordsTurn: 'Converti in testo',
  pdfWordsToText: 'In testo',
  pdfWordsCorrect: 'Qui puoi correggere le lettere sbagliate.',
  pdfWordsNothing: 'Non è stato possibile leggere la scrittura. Puoi digitare il testo.',
  pdfWordsBox: 'Converti in casella di testo',
  pdfWordsCopy: 'Copia solo il testo',
  pdfWordsCopied: 'Testo copiato',
  pdfWordsCopyFailed: 'Non è stato possibile copiare il testo',
  pdfWordsReading: 'Lettura della scrittura a mano',
  pdfWordsReadFailed: 'Non è stato possibile leggere la scrittura a mano. Riprova.',
  pdfWordsTitle: 'Riconoscimento della scrittura',
  pdfWordsAbout:
    'Per convertire la scrittura a mano in testo o cercarla, occorre scaricare una volta i dati di riconoscimento (circa 20 MB). Poi funziona senza internet.',
  pdfWordsStays:
    'Ciò che scrivi viene letto solo su questo dispositivo e non viene inviato altrove.',
  pdfWordsMlKit:
    'Su Android, Google ML Kit invia a Google dati di utilizzo come informazioni sul dispositivo, versione dell’app e codici di errore.',
  pdfWordsWifi: 'Scarica solo con il Wi‑Fi',
  pdfWordsGet: 'Scarica',
  pdfWordsGetting: 'Download dei dati di riconoscimento',
  pdfWordsGettingOn: 'Il download continua anche se chiudi.',
  pdfWordsReady: 'Dati per il riconoscimento della scrittura scaricati',
  pdfWordsOffline: 'Nessuna connessione a internet. Connettiti e scarica di nuovo.',
  pdfWordsNoWifi:
    'Nessun Wi‑Fi. Connettiti al Wi‑Fi o disattiva l’interruttore qui sopra e scarica di nuovo.',
  pdfWordsNoSpace: 'Spazio insufficiente. Libera spazio e scarica di nuovo.',
  pdfWordsNotHere: 'Questo dispositivo non può leggere la scrittura a mano.',
  pdfWordsFailed: 'Non è stato possibile scaricare i dati di riconoscimento. Riprova tra poco.',
  pdfWordsFind: 'Cerca anche nella scrittura',
  pdfWordsFindClose: 'Non proporre la ricerca nella scrittura',
  pdfWordsHit: 'Scrittura',
} as const satisfies Record<keyof typeof zh, string>
