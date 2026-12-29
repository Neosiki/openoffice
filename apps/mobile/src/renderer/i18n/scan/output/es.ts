import type { zh } from './zh'

export const es = {
  scanPaperLabel: 'Tamaño de papel',
  scanPaperImageSize: 'Tamaño de la imagen',
  scanQualityLabel: 'Calidad',
  scanQualityOriginal: 'Original',
  scanQualityBalanced: 'Equilibrada',
  scanQualityCompact: 'Pequeña',
  scanRecentNamesLabel: 'Nombres recientes',
  scanCopyAllText: 'Copiar todo el texto',
  scanCopiedTextToast: 'Se copió el texto de todas las páginas.',
  scanAskAi: 'Preguntar a la IA',
  scanDeleteAfterExportConfirm: 'Exportación finalizada. ¿Eliminar este lote?',
  scanDeleteAfterExportDelete: 'Eliminar',
  scanDeleteAfterExportKeep: 'Conservar',
  scanErrStorageFull: 'No hay suficiente espacio de almacenamiento. El lote sigue guardado.',
  scanErrCopyFailed: 'No se pudo copiar el texto.',
  scanMakeFile: 'Crear archivo',
  scanSizeAbout: 'Aprox. {size}',
  scanResultKeep: 'Aún no se ha guardado. Guárdalo o compártelo para conservar el archivo.',
  scanOcrModelLoading:
    'Descargando el modelo de reconocimiento de texto. Sigue en línea y vuelve a intentarlo en un momento.',
} as const satisfies Record<keyof typeof zh, string>
