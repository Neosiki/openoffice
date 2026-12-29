import type { zh } from './zh'

export const it = {
  scanHomeActionDocument: 'Documento',
  scanHomeActionBook: 'Libro',
  scanHomeActionPhotos: 'Importa da foto',
  scanHomeDraftsHeading: 'Scansioni in corso',
  scanHomeDraftPages: '{n} pagine',
  scanHomeDraftExported: 'Esportato',
  scanHomeDraftMenu: 'Menu per {name}',
  scanHomeDraftDelete: 'Elimina',
  scanHomeDraftDeleteConfirm:
    'Eliminare definitivamente "{name}"? Questa azione non può essere annullata.',
  scanHomeDraftDeletedToast: 'Gruppo di scansione eliminato.',
  scanHomeMlKitDeclinedHint:
    'Avviso dello scanner Google rifiutato: Documento importa foto e il riconoscimento del testo è disattivato.',
  scanStorageTitle: 'Scansioni in corso',
  scanStorageSummary: '{count} gruppi · {size}',
  scanStorageDeleteAll: 'Elimina tutto',
  scanStorageDeleteAllAria: 'Elimina tutte le scansioni in corso',
  scanStorageDeleteAllTitle: 'Eliminare tutte le scansioni in corso?',
  scanStorageDeleteAllBody:
    'Elimina definitivamente {count} gruppi di scansione salvati ({size}). Questa azione non può essere annullata.',
  scanShortcutDisabledToast:
    'Attiva Strumenti PDF nelle Impostazioni per usare la scansione documenti.',
  scanHomeDraftDeleteBusy: 'Impossibile eliminare un gruppo di scansioni aperto o in acquisizione.',
  scanStorageDeleteAllPartial: 'Liberati {size}. Mantenuti {remaining} gruppi in uso.',
  scanStorageDeleteAllBusy:
    'Impossibile eliminare {remaining} gruppi di scansioni attualmente in uso.',
  scanHomeNewHeading: 'Nuova scansione',
  scanHomeActionDocumentDesc: 'Fotografa le pagine di carta una alla volta',
  scanHomeActionBookDesc: 'Divide le due pagine e appiana la curvatura',
  scanHomeActionPhotosDesc: 'Scegli più immagini dalla libreria foto',
  scanHomeKeepHint:
    'Le pagine scansionate restano su questo dispositivo in una raccolta: puoi chiudere e continuare più tardi.',
  scanHomeDraftPageOne: '1 pagina',
  scanRecovered: 'L’app si è chiusa durante la scansione. Pagine conservate in "{name}": {n}.',
  scanRecoveredInsert:
    'L’app si è chiusa prima di inserire le pagine nel PDF. Pagine conservate in "{name}": {n}.',
  scanRecoveredUnread: 'Pagine non leggibili: {n}.',
} as const satisfies Record<keyof typeof zh, string>
