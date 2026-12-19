import type { zh } from './zh'

export const nl = {
  appName: 'Video',
  untitled: 'Nieuwe video',
  loading: 'Video-editor wordt geopend…',
  failEditor: 'De video-editor kon niet worden gestart.',
  btnRetry: 'Opnieuw proberen',
  menuOpenProject: 'Videoproject openen…',
  menuExport: 'Exporteren naar MP4…',
  exportFailed: 'Exporteren mislukt: {error}',
  exporting: 'Exporteren… {percent}%',
  exportDone: 'Opgeslagen als {name}.',
  exportShow: 'Tonen in map',
  btnCancel: 'Annuleren',
  btnClose: 'Sluiten',
} satisfies Record<keyof typeof zh, string>
