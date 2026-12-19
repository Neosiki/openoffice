import type { zh } from './zh'

export const es = {
  appName: 'Vídeo',
  untitled: 'Vídeo nuevo',
  loading: 'Abriendo el editor de vídeo…',
  failEditor: 'No se pudo iniciar el editor de vídeo.',
  btnRetry: 'Reintentar',
  menuOpenProject: 'Abrir proyecto de vídeo…',
  menuExport: 'Exportar a MP4…',
  exportFailed: 'Error al exportar: {error}',
  exporting: 'Exportando… {percent} %',
  exportDone: 'Guardado como {name}.',
  exportShow: 'Mostrar en la carpeta',
  btnCancel: 'Cancelar',
  btnClose: 'Cerrar',
} satisfies Record<keyof typeof zh, string>
