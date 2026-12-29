import type { zh } from './zh'

export const it = {
  pdfOcrOffer: 'Ci sono pagine scansionate',
  pdfOcrStart: 'Riconosci testo',
  pdfOcrPreparing: 'Ricerca delle pagine da leggere…',
  pdfOcrReading: 'Lettura del testo… (pagina {page} di {total})',
  pdfOcrStop: 'Interrompi',
  pdfOcrStopped: 'Interrotto dopo {done} pagine lette su {total}',
  pdfOcrResume: 'Continua',
  pdfOcrRetry: 'Riprova',
  pdfOcrProtected:
    'In un documento protetto da password il testo delle pagine scansionate non viene riconosciuto. È possibile in una copia sbloccata con “{tool}” negli strumenti PDF.',
  pdfOcrClose: 'Chiudi avviso',
  pdfOcrMenu: 'Riconosci il testo delle pagine scansionate',
  pdfOcrDone: 'Tutto il testo è stato letto. Ora puoi cercarlo e copiarlo.',
  pdfOcrDoneFailed: 'Il testo è stato letto, ma alcune pagine non sono leggibili: {pages}',
  pdfOcrNoText: 'Nessun testo trovato nelle pagine scansionate.',
  pdfOcrAllText: 'Non ci sono altre pagine da riconoscere.',
  pdfOcrNotSaved:
    'Il documento è stato salvato, ma non è stato possibile aggiungere al file il testo riconosciuto.',
  pdfOcrGettingModel: 'Preparazione del modello di riconoscimento del testo (solo la prima volta)…',
} as const satisfies Record<keyof typeof zh, string>
