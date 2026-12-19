import type { zh } from './zh'

export const pt = {
  appName: 'Vídeo',
  untitled: 'Novo vídeo',
  loading: 'Abrindo o editor de vídeo…',
  failEditor: 'Não foi possível iniciar o editor de vídeo.',
  btnRetry: 'Tentar novamente',
  menuOpenProject: 'Abrir projeto de vídeo…',
  menuExport: 'Exportar para MP4…',
  exportFailed: 'Falha ao exportar: {error}',
  exporting: 'Exportando… {percent}%',
  exportDone: 'Salvo como {name}.',
  exportShow: 'Mostrar na pasta',
  btnCancel: 'Cancelar',
  btnClose: 'Fechar',
} satisfies Record<keyof typeof zh, string>
