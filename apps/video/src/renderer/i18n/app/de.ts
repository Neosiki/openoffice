import type { zh } from './zh'

export const de = {
  appName: 'Video',
  untitled: 'Neues Video',
  loading: 'Videoeditor wird geöffnet …',
  failEditor: 'Der Videoeditor konnte nicht gestartet werden.',
  btnRetry: 'Erneut versuchen',
  menuOpenProject: 'Videoprojekt öffnen …',
  menuExport: 'Als MP4 exportieren …',
  exportFailed: 'Export fehlgeschlagen: {error}',
  exporting: 'Wird exportiert … {percent} %',
  exportDone: 'Gespeichert als {name}.',
  exportShow: 'Im Ordner anzeigen',
  btnCancel: 'Abbrechen',
  btnClose: 'Schließen',
} satisfies Record<keyof typeof zh, string>
