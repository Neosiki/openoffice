import type { zh } from './zh'

export const it = {
  scanPaperLabel: 'Formato carta',
  scanPaperImageSize: 'Dimensioni immagine',
  scanQualityLabel: 'Qualità',
  scanQualityOriginal: 'Originale',
  scanQualityBalanced: 'Bilanciata',
  scanQualityCompact: 'Ridotta',
  scanRecentNamesLabel: 'Nomi recenti',
  scanCopyAllText: 'Copia tutto il testo',
  scanCopiedTextToast: 'Testo di tutte le pagine copiato.',
  scanAskAi: 'Chiedi all’IA',
  scanDeleteAfterExportConfirm: 'Esportazione completata. Eliminare questo gruppo?',
  scanDeleteAfterExportDelete: 'Elimina',
  scanDeleteAfterExportKeep: 'Conserva',
  scanErrStorageFull: 'Spazio di archiviazione insufficiente. Il gruppo resta salvato.',
  scanErrCopyFailed: 'Impossibile copiare il testo.',
  scanMakeFile: 'Crea file',
  scanSizeAbout: 'Circa {size}',
  scanResultKeep: 'Non ancora salvato. Salva o condividi il file per conservarlo.',
  scanOcrModelLoading:
    'Download del modello di riconoscimento del testo in corso. Resta online e riprova tra poco.',
} as const satisfies Record<keyof typeof zh, string>
