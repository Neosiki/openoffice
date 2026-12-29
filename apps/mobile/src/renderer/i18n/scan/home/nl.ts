import type { zh } from './zh'

export const nl = {
  scanHomeActionDocument: 'Document',
  scanHomeActionBook: 'Boek',
  scanHomeActionPhotos: 'Importeren uit foto’s',
  scanHomeDraftsHeading: 'Lopende scans',
  scanHomeDraftPages: '{n} pagina’s',
  scanHomeDraftExported: 'Geëxporteerd',
  scanHomeDraftMenu: 'Menu voor {name}',
  scanHomeDraftDelete: 'Verwijderen',
  scanHomeDraftDeleteConfirm:
    '"{name}" definitief verwijderen? Dit kan niet ongedaan worden gemaakt.',
  scanHomeDraftDeletedToast: 'Scanbundel verwijderd.',
  scanHomeMlKitDeclinedHint:
    'Melding van Google-scanner geweigerd: Document importeert foto’s en tekstherkenning staat uit.',
  scanStorageTitle: 'Lopende scans',
  scanStorageSummary: '{count} bundels · {size}',
  scanStorageDeleteAll: 'Alles verwijderen',
  scanStorageDeleteAllAria: 'Alle lopende scans verwijderen',
  scanStorageDeleteAllTitle: 'Alle lopende scans verwijderen?',
  scanStorageDeleteAllBody:
    'Verwijdert {count} opgeslagen scanbundels ({size}) definitief. Dit kan niet ongedaan worden gemaakt.',
  scanShortcutDisabledToast:
    'Schakel PDF-hulpmiddelen in via Instellingen om documenten te scannen.',
  scanHomeDraftDeleteBusy:
    'Een geopende scanbundel of een bundel die wordt vastgelegd kan niet worden verwijderd.',
  scanStorageDeleteAllPartial: '{size} vrijgemaakt. {remaining} bundels in gebruik zijn bewaard.',
  scanStorageDeleteAllBusy:
    '{remaining} scanbundels die in gebruik zijn kunnen niet worden verwijderd.',
  scanHomeNewHeading: 'Nieuwe scan',
  scanHomeActionDocumentDesc: 'Leg papieren pagina’s één voor één vast',
  scanHomeActionBookDesc: 'Splitst dubbele pagina’s en maakt ze vlak',
  scanHomeActionPhotosDesc: 'Kies meerdere foto’s uit je bibliotheek',
  scanHomeKeepHint:
    'Gescande pagina’s blijven als bundel op dit apparaat, zodat je later verder kunt gaan.',
  scanHomeDraftPageOne: '1 pagina',
  scanRecovered: 'De app werd tijdens het scannen gesloten. Pagina’s bewaard in "{name}": {n}.',
  scanRecoveredInsert:
    'De app werd gesloten voordat de pagina’s in de PDF stonden. Pagina’s bewaard in "{name}": {n}.',
  scanRecoveredUnread: 'Pagina’s die niet gelezen konden worden: {n}.',
} as const satisfies Record<keyof typeof zh, string>
