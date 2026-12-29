import type { zh } from './zh'

export const nl = {
  scanPaperLabel: 'Papierformaat',
  scanPaperImageSize: 'Afbeeldingsgrootte',
  scanQualityLabel: 'Kwaliteit',
  scanQualityOriginal: 'Origineel',
  scanQualityBalanced: 'Gebalanceerd',
  scanQualityCompact: 'Klein',
  scanRecentNamesLabel: 'Recente namen',
  scanCopyAllText: 'Alle tekst kopiëren',
  scanCopiedTextToast: 'Tekst van alle pagina’s gekopieerd.',
  scanAskAi: 'Vraag AI',
  scanDeleteAfterExportConfirm: 'Exporteren voltooid. Deze bundel verwijderen?',
  scanDeleteAfterExportDelete: 'Verwijderen',
  scanDeleteAfterExportKeep: 'Bewaren',
  scanErrStorageFull: 'Onvoldoende opslagruimte. Uw bundel blijft bewaard.',
  scanErrCopyFailed: 'Kan tekst niet kopiëren.',
  scanMakeFile: 'Bestand maken',
  scanSizeAbout: 'Ongeveer {size}',
  scanResultKeep: 'Nog niet opgeslagen. Sla het bestand op of deel het om het te bewaren.',
  scanOcrModelLoading:
    'Het tekstherkenningsmodel wordt gedownload. Blijf online en probeer het zo opnieuw.',
} as const satisfies Record<keyof typeof zh, string>
