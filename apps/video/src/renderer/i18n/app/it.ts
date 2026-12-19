import type { zh } from './zh'

export const it = {
  appName: 'Video',
  untitled: 'Nuovo video',
  loading: 'Apertura dell’editor video…',
  failEditor: 'Impossibile avviare l’editor video.',
  btnRetry: 'Riprova',
  menuOpenProject: 'Apri progetto video…',
  menuExport: 'Esporta in MP4…',
  exportFailed: 'Esportazione non riuscita: {error}',
  exporting: 'Esportazione in corso… {percent}%',
  exportDone: 'Salvato come {name}.',
  exportShow: 'Mostra nella cartella',
  btnCancel: 'Annulla',
  btnClose: 'Chiudi',
} satisfies Record<keyof typeof zh, string>
