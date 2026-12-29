import type { zh } from './zh'

export const es = {
  scanHomeActionDocument: 'Documento',
  scanHomeActionBook: 'Libro',
  scanHomeActionPhotos: 'Importar fotos',
  scanHomeDraftsHeading: 'Escaneos en curso',
  scanHomeDraftPages: '{n} páginas',
  scanHomeDraftExported: 'Exportado',
  scanHomeDraftMenu: 'Menú de {name}',
  scanHomeDraftDelete: 'Eliminar',
  scanHomeDraftDeleteConfirm:
    '¿Eliminar permanentemente «{name}»? Esta acción no se puede deshacer.',
  scanHomeDraftDeletedToast: 'Lote de escaneo eliminado.',
  scanHomeMlKitDeclinedHint:
    'Aviso del escáner de Google rechazado: Documento importa fotos y el reconocimiento de texto está desactivado.',
  scanStorageTitle: 'Escaneos en curso',
  scanStorageSummary: '{count} lotes · {size}',
  scanStorageDeleteAll: 'Eliminar todo',
  scanStorageDeleteAllAria: 'Eliminar todos los escaneos en curso',
  scanStorageDeleteAllTitle: '¿Eliminar todos los escaneos en curso?',
  scanStorageDeleteAllBody:
    'Elimina permanentemente {count} lotes guardados ({size}). Esta acción no se puede deshacer.',
  scanShortcutDisabledToast:
    'Activa Herramientas PDF en Configuración para usar el escaneo de documentos.',
  scanHomeDraftDeleteBusy: 'No se puede eliminar un lote de escaneo que está abierto o capturando.',
  scanStorageDeleteAllPartial: 'Se liberaron {size}. Se conservaron {remaining} lotes en uso.',
  scanStorageDeleteAllBusy: 'No se pueden eliminar {remaining} lotes de escaneo que están en uso.',
  scanHomeNewHeading: 'Nuevo escaneo',
  scanHomeActionDocumentDesc: 'Captura las páginas en papel una a una',
  scanHomeActionBookDesc: 'Separa las dos páginas y aplana la curva',
  scanHomeActionPhotosDesc: 'Elige varias imágenes de tu fototeca',
  scanHomeKeepHint:
    'Las páginas escaneadas se quedan en este dispositivo como un lote: puedes cerrar y seguir más tarde.',
  scanHomeDraftPageOne: '1 página',
  scanRecovered: 'La app se cerró mientras escaneabas. Páginas guardadas en «{name}»: {n}.',
  scanRecoveredInsert:
    'La app se cerró antes de insertar las páginas en el PDF. Páginas guardadas en «{name}»: {n}.',
  scanRecoveredUnread: 'Páginas que no se pudieron leer: {n}.',
} as const satisfies Record<keyof typeof zh, string>
