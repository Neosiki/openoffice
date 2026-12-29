import type { zh } from './zh'

export const en = {
  scanHomeActionDocument: 'Document',
  scanHomeActionBook: 'Book',
  scanHomeActionPhotos: 'Import from photos',
  scanHomeDraftsHeading: 'In-progress scans',
  scanHomeDraftPages: '{n} pages',
  scanHomeDraftExported: 'Exported',
  scanHomeDraftMenu: 'Menu for {name}',
  scanHomeDraftDelete: 'Delete',
  scanHomeDraftDeleteConfirm: 'Permanently delete "{name}"? This cannot be undone.',
  scanHomeDraftDeletedToast: 'Scan bundle deleted.',
  scanHomeMlKitDeclinedHint:
    'Google scanner notice was declined: Document imports photos and text recognition is turned off.',
  scanStorageTitle: 'In-progress scans',
  scanStorageSummary: '{count} bundles · {size}',
  scanStorageDeleteAll: 'Delete all',
  scanStorageDeleteAllAria: 'Delete all in-progress scans',
  scanStorageDeleteAllTitle: 'Delete all in-progress scans?',
  scanStorageDeleteAllBody:
    'Permanently deletes {count} saved scan bundles ({size}). This cannot be undone.',
  scanShortcutDisabledToast: 'Turn on PDF tools in Settings to use Document scan.',
  scanHomeDraftDeleteBusy: 'Cannot delete a scan bundle that is open or capturing.',
  scanStorageDeleteAllPartial: 'Freed {size}. Kept {remaining} scan bundles in use.',
  scanStorageDeleteAllBusy: 'Cannot delete {remaining} scan bundles currently in use.',
  scanHomeNewHeading: 'New scan',
  scanHomeActionDocumentDesc: 'Capture paper pages one at a time',
  scanHomeActionBookDesc: 'Splits open pages and flattens the curve',
  scanHomeActionPhotosDesc: 'Pick several pictures from your library',
  scanHomeKeepHint:
    'Scanned pages stay on this device as a bundle, so you can close this and come back later.',
  scanHomeDraftPageOne: '1 page',
  scanRecovered: 'The app closed while you were scanning. Pages kept in “{name}”: {n}.',
  scanRecoveredInsert:
    'The app closed before the pages were inserted into the PDF. Pages kept in “{name}”: {n}.',
  scanRecoveredUnread: 'Pages that could not be read: {n}.',
} as const satisfies Record<keyof typeof zh, string>
