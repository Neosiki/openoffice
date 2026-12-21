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
  scanHomeEmptyTitle: 'No hay escaneos en curso.',
  scanHomeEmptyBody:
    'Inicia un escaneo de documento o importa fotos arriba y tu progreso quedará aquí.',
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
} as const satisfies Record<keyof typeof zh, string>
