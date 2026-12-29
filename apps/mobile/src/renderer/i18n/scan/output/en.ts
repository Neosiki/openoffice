import type { zh } from './zh'

export const en = {
  scanPaperLabel: 'Paper size',
  scanPaperImageSize: 'Image size',
  scanQualityLabel: 'Quality',
  scanQualityOriginal: 'Original',
  scanQualityBalanced: 'Balanced',
  scanQualityCompact: 'Small',
  scanRecentNamesLabel: 'Recent names',
  scanCopyAllText: 'Copy all text',
  scanCopiedTextToast: 'Copied text from all pages.',
  scanAskAi: 'Ask AI',
  scanDeleteAfterExportConfirm: 'Export finished. Delete this bundle?',
  scanDeleteAfterExportDelete: 'Delete',
  scanDeleteAfterExportKeep: 'Keep',
  scanErrStorageFull: 'Not enough storage space. Your bundle is still saved.',
  scanErrCopyFailed: 'Could not copy text.',
  scanMakeFile: 'Create file',
  scanSizeAbout: 'About {size}',
  scanResultKeep: 'Not saved yet. Save or share it to keep the file.',
  scanOcrModelLoading:
    'Downloading the text recognition model. Stay online and try again in a moment.',
} as const satisfies Record<keyof typeof zh, string>
