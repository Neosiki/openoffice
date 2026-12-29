import type { zh } from './zh'

export const cs = {
  pdfOcrOffer: 'Některé stránky jsou naskenované',
  pdfOcrStart: 'Rozpoznat text',
  pdfOcrPreparing: 'Hledají se stránky ke čtení…',
  pdfOcrReading: 'Čte se text… (stránka {page} z {total})',
  pdfOcrStop: 'Zastavit',
  pdfOcrStopped: 'Zastaveno po přečtení {done} z {total} stránek',
  pdfOcrResume: 'Pokračovat',
  pdfOcrRetry: 'Zkusit znovu',
  pdfOcrProtected:
    'V dokumentu chráněném heslem se text na naskenovaných stránkách nerozpoznává. Jde to v kopii odemčené pomocí „{tool}“ v nástrojích PDF.',
  pdfOcrClose: 'Zavřít upozornění',
  pdfOcrMenu: 'Rozpoznat text na naskenovaných stránkách',
  pdfOcrDone: 'Celý text je přečtený. Teď v něm můžete hledat a kopírovat ho.',
  pdfOcrDoneFailed: 'Text je přečtený, ale některé stránky se přečíst nepodařilo: {pages}',
  pdfOcrNoText: 'Na naskenovaných stránkách nebyl nalezen žádný text.',
  pdfOcrAllText: 'Nejsou žádné další stránky k rozpoznání.',
  pdfOcrNotSaved: 'Dokument je uložený, ale rozpoznaný text se nepodařilo přidat do souboru.',
  pdfOcrGettingModel: 'Připravuje se model pro rozpoznávání textu (jen poprvé)…',
} as const satisfies Record<keyof typeof zh, string>
