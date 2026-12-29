import type { zh } from './zh'

export const de = {
  pdfOcrOffer: 'Einige Seiten sind gescannt',
  pdfOcrStart: 'Text erkennen',
  pdfOcrPreparing: 'Seiten werden gesucht…',
  pdfOcrReading: 'Text wird gelesen… (Seite {page} von {total})',
  pdfOcrStop: 'Anhalten',
  pdfOcrStopped: 'Nach {done} von {total} Seiten angehalten',
  pdfOcrResume: 'Weiterlesen',
  pdfOcrRetry: 'Erneut versuchen',
  pdfOcrProtected:
    'In einem kennwortgeschützten Dokument wird der Text gescannter Seiten nicht erkannt. In einer Kopie, die mit „{tool}“ in den PDF-Werkzeugen entsperrt wurde, geht es.',
  pdfOcrClose: 'Hinweis schließen',
  pdfOcrMenu: 'Text auf gescannten Seiten erkennen',
  pdfOcrDone: 'Der gesamte Text wurde gelesen. Sie können ihn jetzt suchen und kopieren.',
  pdfOcrDoneFailed: 'Der Text wurde gelesen, einige Seiten ließen sich aber nicht lesen: {pages}',
  pdfOcrNoText: 'Auf den gescannten Seiten wurde kein Text gefunden.',
  pdfOcrAllText: 'Es gibt keine weiteren Seiten zu erkennen.',
  pdfOcrNotSaved:
    'Das Dokument wurde gespeichert, der erkannte Text konnte aber nicht in die Datei übernommen werden.',
  pdfOcrGettingModel: 'Das Modell zur Texterkennung wird vorbereitet (nur einmal nötig)…',
} as const satisfies Record<keyof typeof zh, string>
