import type { zh } from './zh'

export const de = {
  scanPaperLabel: 'Papierformat',
  scanPaperImageSize: 'Bildgröße',
  scanQualityLabel: 'Qualität',
  scanQualityOriginal: 'Original',
  scanQualityBalanced: 'Ausgewogen',
  scanQualityCompact: 'Klein',
  scanRecentNamesLabel: 'Zuletzt verwendet',
  scanCopyAllText: 'Gesamten Text kopieren',
  scanCopiedTextToast: 'Text aller Seiten wurde kopiert.',
  scanAskAi: 'KI fragen',
  scanDeleteAfterExportConfirm: 'Export abgeschlossen. Dieses Paket löschen?',
  scanDeleteAfterExportDelete: 'Löschen',
  scanDeleteAfterExportKeep: 'Behalten',
  scanErrStorageFull: 'Nicht genügend Speicherplatz. Ihr Paket bleibt gespeichert.',
  scanErrCopyFailed: 'Text konnte nicht kopiert werden.',
  scanMakeFile: 'Datei erstellen',
  scanSizeAbout: 'ca. {size}',
  scanResultKeep: 'Noch nicht gespeichert. Speichere oder teile die Datei, um sie zu behalten.',
  scanOcrModelLoading:
    'Das Texterkennungsmodell wird geladen. Bleib online und versuche es gleich noch einmal.',
} as const satisfies Record<keyof typeof zh, string>
