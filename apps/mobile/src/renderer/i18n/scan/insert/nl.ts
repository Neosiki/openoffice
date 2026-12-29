import type { zh } from './zh'

export const nl = {
  scanInsertEntry: 'Scannen en invoegen',
  scanInsertTitle: 'Scannen en invoegen',
  scanInsertStartHint:
    'Gescande pagina’s worden in deze PDF ingevoegd en bij het sluiten verwijderd.',
  scanInsertPageSizeHint:
    'Ingevoegde pagina’s nemen het formaat van de vorige pagina over (of de volgende aan het begin).',
  scanInsertSheetCount: '{n} gescande pagina’s invoegen.',
  scanInsertSheetCountOne: '1 gescande pagina invoegen.',
  scanInsertPreparing: 'Gescande pagina’s voorbereiden…',
  scanInsertFailed: 'Kan gescande pagina’s niet invoegen.',
  scanInsertNext: 'Kies de plek',
  scanInsertDiscardConfirm: 'Gescande pagina’s weggooien?',
} as const satisfies Record<keyof typeof zh, string>
