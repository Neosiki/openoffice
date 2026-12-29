import type { zh } from './zh'

export const cs = {
  pdfAloudMenu: 'Číst nahlas',
  pdfAloudPrevious: 'Předchozí věta',
  pdfAloudNext: 'Další věta',
  pdfAloudPlay: 'Číst',
  pdfAloudPause: 'Pozastavit',
  pdfAloudVoice: 'Hlas',
  pdfAloudVoiceNumber: 'Hlas {n} ({language})',
  pdfAloudClose: 'Zavřít čtení',
  pdfAloudNoText: 'Není tu žádný text ke čtení.',
  pdfAloudNoVoice:
    'Pro tento jazyk ({language}) chybí hlas. Stáhněte ho v nastavení telefonu v části převodu textu na řeč.',
  pdfAloudNoEngine: 'Tento telefon nemá převod textu na řeč. Zkontrolujte nastavení telefonu.',
  pdfAloudRecording: 'Během nahrávání nelze číst nahlas.',
  pdfAloudFailed: 'Čtení se nezdařilo. Zkuste to znovu.',
} as const satisfies Record<keyof typeof zh, string>
