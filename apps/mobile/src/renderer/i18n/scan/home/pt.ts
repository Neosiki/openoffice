import type { zh } from './zh'

export const pt = {
  scanHomeActionDocument: 'Documento',
  scanHomeActionBook: 'Livro',
  scanHomeActionPhotos: 'Importar fotos',
  scanHomeDraftsHeading: 'Digitalizações em andamento',
  scanHomeDraftPages: '{n} páginas',
  scanHomeDraftExported: 'Exportado',
  scanHomeDraftMenu: 'Menu de {name}',
  scanHomeDraftDelete: 'Excluir',
  scanHomeDraftDeleteConfirm: 'Excluir "{name}" permanentemente? Esta ação não pode ser desfeita.',
  scanHomeDraftDeletedToast: 'Lote de digitalização excluído.',
  scanHomeMlKitDeclinedHint:
    'Aviso do scanner do Google recusado: Documento importa fotos e o reconhecimento de texto está desativado.',
  scanStorageTitle: 'Digitalizações em andamento',
  scanStorageSummary: '{count} lotes · {size}',
  scanStorageDeleteAll: 'Excluir tudo',
  scanStorageDeleteAllAria: 'Excluir todas as digitalizações em andamento',
  scanStorageDeleteAllTitle: 'Excluir todas as digitalizações em andamento?',
  scanStorageDeleteAllBody:
    'Exclui permanentemente {count} lotes salvos ({size}). Esta ação não pode ser desfeita.',
  scanShortcutDisabledToast:
    'Ative Ferramentas de PDF em Configurações para digitalizar documentos.',
  scanHomeDraftDeleteBusy: 'Não é possível excluir um lote de digitalização aberto ou em captura.',
  scanStorageDeleteAllPartial: '{size} liberados. {remaining} lotes em uso foram mantidos.',
  scanStorageDeleteAllBusy: 'Não é possível excluir {remaining} lotes de digitalização em uso.',
  scanHomeNewHeading: 'Nova digitalização',
  scanHomeActionDocumentDesc: 'Fotografe as páginas de papel uma a uma',
  scanHomeActionBookDesc: 'Separa as duas páginas e aplaina a curvatura',
  scanHomeActionPhotosDesc: 'Escolha várias imagens da sua galeria',
  scanHomeKeepHint:
    'As páginas digitalizadas ficam neste dispositivo em um lote: você pode fechar e continuar depois.',
  scanHomeDraftPageOne: '1 página',
  scanRecovered: 'O app fechou durante a digitalização. Páginas mantidas em "{name}": {n}.',
  scanRecoveredInsert:
    'O app fechou antes de inserir as páginas no PDF. Páginas mantidas em "{name}": {n}.',
  scanRecoveredUnread: 'Páginas que não puderam ser lidas: {n}.',
} as const satisfies Record<keyof typeof zh, string>
