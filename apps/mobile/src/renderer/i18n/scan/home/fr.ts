import type { zh } from './zh'

export const fr = {
  scanHomeActionDocument: 'Document',
  scanHomeActionBook: 'Livre',
  scanHomeActionPhotos: 'Importer des photos',
  scanHomeDraftsHeading: 'Numérisations en cours',
  scanHomeDraftPages: '{n} pages',
  scanHomeDraftExported: 'Exporté',
  scanHomeDraftMenu: 'Menu de {name}',
  scanHomeDraftDelete: 'Supprimer',
  scanHomeDraftDeleteConfirm:
    'Supprimer définitivement « {name} » ? Cette action est irréversible.',
  scanHomeDraftDeletedToast: 'Numérisation supprimée.',
  scanHomeMlKitDeclinedHint:
    'Avis du scanner Google refusé : Document importe des photos et la reconnaissance de texte est désactivée.',
  scanStorageTitle: 'Numérisations en cours',
  scanStorageSummary: '{count} lots · {size}',
  scanStorageDeleteAll: 'Tout supprimer',
  scanStorageDeleteAllAria: 'Supprimer toutes les numérisations en cours',
  scanStorageDeleteAllTitle: 'Supprimer toutes les numérisations en cours ?',
  scanStorageDeleteAllBody:
    'Supprime définitivement {count} lots enregistrés ({size}). Cette action est irréversible.',
  scanShortcutDisabledToast: 'Activez Outils PDF dans les paramètres pour numériser des documents.',
  scanHomeDraftDeleteBusy: 'Impossible de supprimer un lot en cours d’ouverture ou de capture.',
  scanStorageDeleteAllPartial:
    '{size} libérés. {remaining} lots en cours d’utilisation ont été conservés.',
  scanStorageDeleteAllBusy:
    'Impossible de supprimer {remaining} lots de numérisation actuellement utilisés.',
  scanHomeNewHeading: 'Nouvelle numérisation',
  scanHomeActionDocumentDesc: 'Photographiez les pages papier une par une',
  scanHomeActionBookDesc: 'Sépare les deux pages et aplanit la courbure',
  scanHomeActionPhotosDesc: 'Choisissez plusieurs images de votre photothèque',
  scanHomeKeepHint:
    'Les pages numérisées restent sur cet appareil sous forme de lot : vous pouvez fermer et reprendre plus tard.',
  scanHomeDraftPageOne: '1 page',
  scanRecovered:
    'L’application s’est fermée pendant la numérisation. Pages conservées dans « {name} » : {n}.',
  scanRecoveredInsert:
    'L’application s’est fermée avant l’insertion dans le PDF. Pages conservées dans « {name} » : {n}.',
  scanRecoveredUnread: 'Pages illisibles : {n}.',
} as const satisfies Record<keyof typeof zh, string>
