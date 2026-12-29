import type { zh } from './zh'

export const cs = {
  scanHomeActionDocument: 'Dokument',
  scanHomeActionBook: 'Kniha',
  scanHomeActionPhotos: 'Importovat z fotek',
  scanHomeDraftsHeading: 'Rozpracované skeny',
  scanHomeDraftPages: '{n} str.',
  scanHomeDraftExported: 'Exportováno',
  scanHomeDraftMenu: 'Nabídka pro {name}',
  scanHomeDraftDelete: 'Smazat',
  scanHomeDraftDeleteConfirm: 'Trvale smazat „{name}“? Tuto akci nelze vrátit zpět.',
  scanHomeDraftDeletedToast: 'Sada skenů byla smazána.',
  scanHomeMlKitDeclinedHint:
    'Upozornění skeneru Google bylo odmítnuto: Dokument importuje fotky a rozpoznávání textu je vypnuté.',
  scanStorageTitle: 'Rozpracované skeny',
  scanStorageSummary: '{count} sad · {size}',
  scanStorageDeleteAll: 'Smazat vše',
  scanStorageDeleteAllAria: 'Smazat všechny rozpracované skeny',
  scanStorageDeleteAllTitle: 'Smazat všechny rozpracované skeny?',
  scanStorageDeleteAllBody:
    'Trvale smaže {count} uložených sad skenů ({size}). Tuto akci nelze vrátit zpět.',
  scanShortcutDisabledToast:
    'Chcete-li používat skenování dokumentů, zapněte v Nastavení Nástroje PDF.',
  scanHomeDraftDeleteBusy: 'Sadu skenů, která je otevřená nebo se právě snímá, nelze smazat.',
  scanStorageDeleteAllPartial: 'Uvolněno {size}. Ponecháno {remaining} používaných sad.',
  scanStorageDeleteAllBusy: 'Nelze smazat {remaining} sad skenů, které se právě používají.',
  scanHomeNewHeading: 'Nový sken',
  scanHomeActionDocumentDesc: 'Foťte papírové stránky jednu po druhé',
  scanHomeActionBookDesc: 'Rozdělí dvoustranu a narovná zakřivení',
  scanHomeActionPhotosDesc: 'Vyberte několik obrázků z galerie',
  scanHomeKeepHint:
    'Naskenované stránky zůstanou v tomto zařízení jako sada, takže můžete zavřít a pokračovat později.',
  scanHomeDraftPageOne: '1 str.',
  scanRecovered: 'Aplikace se při skenování zavřela. Stránky uložené v sadě „{name}“: {n}.',
  scanRecoveredInsert:
    'Aplikace se zavřela dříve, než se stránky vložily do PDF. Stránky uložené v sadě „{name}“: {n}.',
  scanRecoveredUnread: 'Stránky, které se nepodařilo přečíst: {n}.',
} as const satisfies Record<keyof typeof zh, string>
