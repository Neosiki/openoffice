import type { zh } from './zh'

export const es = {
  scanInsertEntry: 'Escanear e insertar',
  scanInsertTitle: 'Escanear e insertar',
  scanInsertStartHint: 'Las páginas escaneadas se insertan en este PDF y se descartan al cerrar.',
  scanInsertPageSizeHint:
    'Las páginas insertadas igualan el tamaño de la página anterior (o la siguiente si van al principio).',
  scanInsertSheetCount: 'Insertar {n} páginas escaneadas.',
  scanInsertSheetCountOne: 'Insertar 1 página escaneada.',
  scanInsertPreparing: 'Preparando páginas escaneadas…',
  scanInsertFailed: 'No se pudieron insertar las páginas escaneadas.',
  scanInsertNext: 'Elegir dónde',
  scanInsertDiscardConfirm: '¿Descartar las páginas escaneadas?',
} as const satisfies Record<keyof typeof zh, string>
