import type { zh } from './zh'

export const pt = {
  scanInsertEntry: 'Digitalizar e inserir',
  scanInsertTitle: 'Digitalizar e inserir',
  scanInsertStartHint: 'As páginas digitalizadas são inseridas neste PDF e descartadas ao fechar.',
  scanInsertPageSizeHint:
    'As páginas inseridas seguem o tamanho da página anterior (ou da seguinte se inseridas no início).',
  scanInsertSheetCount: 'Inserir {n} páginas digitalizadas.',
  scanInsertSheetCountOne: 'Inserir 1 página digitalizada.',
  scanInsertPreparing: 'Preparando páginas digitalizadas…',
  scanInsertFailed: 'Não foi possível inserir as páginas digitalizadas.',
  scanInsertNext: 'Escolher onde',
  scanInsertDiscardConfirm: 'Descartar as páginas digitalizadas?',
} as const satisfies Record<keyof typeof zh, string>
