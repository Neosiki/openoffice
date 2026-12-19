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
  speechAskTitle: 'Untertitel aus der Sprache erstellen?',
  speechAsk:
    'Ein Sprachmodell ({size} MB) muss einmal heruntergeladen werden. Der Ton wird nur auf diesem Computer verarbeitet und nirgendwohin gesendet.',
  speechGet: 'Herunterladen',
  speechGetting: 'Sprachmodell wird heruntergeladen… {percent} %',
  speechHearing: 'Gesprochenes wird mitgeschrieben… {percent} %',
  speechNoModel: 'Für Untertitel aus der Sprache muss das Sprachmodell heruntergeladen werden.',
  speechGetFailed:
    'Das Sprachmodell konnte nicht heruntergeladen werden. Prüfen Sie die Internetverbindung und versuchen Sie es erneut.',
  speechFailed: 'Das Gesprochene konnte nicht mitgeschrieben werden. Versuchen Sie es erneut.',
  speechStopped: 'Mitschreiben angehalten.',
} satisfies Record<keyof typeof zh, string>
