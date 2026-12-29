import type { en } from './en'

export const de = {
  settings: 'Einstellungen',
  back: 'Zurück zu den Dokumenten',
  readFailed: 'Dieses Projekt konnte nicht gelesen werden.',
  tryAgain: 'Erneut versuchen',
  newer:
    'Die gemeinsamen Inhalte stammen aus einer neueren Version von GenOffice. Hier können Sie sie ansehen. Um sie zu ändern, aktualisieren Sie die App.',
  unwritable:
    'In diesen Ordner kann nicht geschrieben werden. Die gemeinsamen Inhalte und die Dokumentlisten lassen sich daher nicht ändern.',
  failedMissing: 'Das ging nicht: Der Eintrag ist nicht mehr vorhanden.',
  failedUnwritable: 'Nicht gespeichert: In diesen Ordner kann nicht geschrieben werden.',
  failedNewer:
    'Nicht gespeichert: Die gemeinsamen Inhalte stammen aus einer neueren Version von GenOffice.',
  failedFull: 'Für weitere gemeinsame Inhalte ist kein Platz. Entfernen Sie zuerst etwas.',
  failed: 'Das hat nicht geklappt. Versuchen Sie es erneut.',
} satisfies Record<keyof typeof en, string>
