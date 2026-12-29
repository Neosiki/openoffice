import type { zh } from './zh'

export const de = {
  scanHomeActionDocument: 'Dokument',
  scanHomeActionBook: 'Buch',
  scanHomeActionPhotos: 'Aus Fotos importieren',
  scanHomeDraftsHeading: 'Laufende Scans',
  scanHomeDraftPages: '{n} Seiten',
  scanHomeDraftExported: 'Exportiert',
  scanHomeDraftMenu: 'Menü für {name}',
  scanHomeDraftDelete: 'Löschen',
  scanHomeDraftDeleteConfirm:
    '„{name}“ dauerhaft löschen? Dies kann nicht rückgängig gemacht werden.',
  scanHomeDraftDeletedToast: 'Scan-Stapel gelöscht.',
  scanHomeMlKitDeclinedHint:
    'Google-Scanner-Hinweis abgelehnt: Dokument importiert Fotos und die Texterkennung ist deaktiviert.',
  scanStorageTitle: 'Laufende Scans',
  scanStorageSummary: '{count} Stapel · {size}',
  scanStorageDeleteAll: 'Alle löschen',
  scanStorageDeleteAllAria: 'Alle laufenden Scans löschen',
  scanStorageDeleteAllTitle: 'Alle laufenden Scans löschen?',
  scanStorageDeleteAllBody:
    'Löscht {count} gespeicherte Scan-Stapel ({size}) dauerhaft. Dies kann nicht rückgängig gemacht werden.',
  scanShortcutDisabledToast:
    'Aktiviere PDF-Werkzeuge in den Einstellungen, um Dokumente zu scannen.',
  scanHomeDraftDeleteBusy:
    'Ein geöffneter oder gerade aufnehmender Scan-Stapel kann nicht gelöscht werden.',
  scanStorageDeleteAllPartial:
    '{size} freigegeben. {remaining} verwendete Scan-Stapel wurden behalten.',
  scanStorageDeleteAllBusy:
    '{remaining} derzeit verwendete Scan-Stapel können nicht gelöscht werden.',
  scanHomeNewHeading: 'Neuer Scan',
  scanHomeActionDocumentDesc: 'Papierseiten einzeln aufnehmen',
  scanHomeActionBookDesc: 'Teilt Doppelseiten und glättet die Wölbung',
  scanHomeActionPhotosDesc: 'Mehrere Bilder aus der Fotomediathek wählen',
  scanHomeKeepHint:
    'Gescannte Seiten bleiben als Stapel auf diesem Gerät. Du kannst schließen und später weitermachen.',
  scanHomeDraftPageOne: '1 Seite',
  scanRecovered: 'Die App wurde beim Scannen beendet. In „{name}“ behaltene Seiten: {n}.',
  scanRecoveredInsert:
    'Die App wurde vor dem Einfügen in das PDF beendet. In „{name}“ behaltene Seiten: {n}.',
  scanRecoveredUnread: 'Nicht lesbare Seiten: {n}.',
} as const satisfies Record<keyof typeof zh, string>
