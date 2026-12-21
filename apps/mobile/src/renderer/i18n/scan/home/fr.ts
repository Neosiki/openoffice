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
  scanHomeEmptyTitle: 'Aucune numérisation en cours.',
  scanHomeEmptyBody:
    'Lancez une numérisation ou importez des photos ci-dessus : vos lots resteront ici.',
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
} as const satisfies Record<keyof typeof zh, string>
