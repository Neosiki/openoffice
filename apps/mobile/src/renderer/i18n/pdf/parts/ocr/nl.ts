import type { zh } from './zh'

export const nl = {
  pdfOcrOffer: 'Er zijn gescande pagina’s',
  pdfOcrStart: 'Tekst herkennen',
  pdfOcrPreparing: 'Pagina’s zoeken om te lezen…',
  pdfOcrReading: 'Tekst lezen… (pagina {page} van {total})',
  pdfOcrStop: 'Stoppen',
  pdfOcrStopped: 'Gestopt na {done} van {total} gelezen pagina’s',
  pdfOcrResume: 'Doorgaan',
  pdfOcrRetry: 'Opnieuw proberen',
  pdfOcrProtected:
    'In een document met een wachtwoord wordt tekst op gescande pagina’s niet herkend. In een kopie die met ‘{tool}’ in de PDF-hulpmiddelen is ontgrendeld, kan het wel.',
  pdfOcrClose: 'Melding sluiten',
  pdfOcrMenu: 'Tekst op gescande pagina’s herkennen',
  pdfOcrDone: 'Alle tekst is gelezen. Je kunt er nu in zoeken en kopiëren.',
  pdfOcrDoneFailed:
    'De tekst is gelezen, maar sommige pagina’s konden niet worden gelezen: {pages}',
  pdfOcrNoText: 'Er is geen tekst gevonden op de gescande pagina’s.',
  pdfOcrAllText: 'Er zijn geen pagina’s meer om te herkennen.',
  pdfOcrNotSaved:
    'Het document is opgeslagen, maar de herkende tekst kon niet aan het bestand worden toegevoegd.',
  pdfOcrGettingModel: 'Het model voor tekstherkenning wordt voorbereid (eenmalig)…',
} as const satisfies Record<keyof typeof zh, string>
