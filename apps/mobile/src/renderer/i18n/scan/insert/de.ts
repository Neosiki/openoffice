import type { zh } from './zh'

export const de = {
  scanInsertEntry: 'Scannen & einfügen',
  scanInsertTitle: 'Scannen und einfügen',
  scanInsertStartHint:
    'Gescannte Seiten werden direkt in dieses PDF eingefügt und beim Schließen verworfen.',
  scanInsertPageSizeHint:
    'Eingefügte Seiten übernehmen die Größe der vorherigen Seite (bzw. der nächsten am Anfang).',
  scanInsertSheetCount: '{n} gescannte Seiten einfügen.',
  scanInsertSheetCountOne: '1 gescannte Seite einfügen.',
  scanInsertPreparing: 'Gescannte Seiten werden vorbereitet…',
  scanInsertFailed: 'Gescannte Seiten konnten nicht eingefügt werden.',
  scanInsertNext: 'Position wählen',
  scanInsertDiscardConfirm: 'Gescannte Seiten verwerfen?',
} as const satisfies Record<keyof typeof zh, string>
