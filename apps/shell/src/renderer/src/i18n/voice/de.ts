import type { zh } from './zh'

export const de = {
  recording: 'Aufnahme läuft',
  paused: 'Pausiert',
  showRecording: 'Zur Aufnahme',
  unsavedTitle: 'Nicht gespeicherte Aufnahmen',
  recordedOn: 'Aufgenommen: {when}',
  addedTo: 'An {name} angehängt',
  unread: 'Ton teilweise nicht lesbar',
  checking: 'Wird geprüft',
  open: 'Öffnen',
  delete: 'Löschen',
  openOne: '{name} öffnen',
  deleteOne: '{name} löschen',
  models: 'Transkriptionsmodelle',
  modelsDesc:
    'Die Modelle, die Aufnahmen in Text umwandeln, belegen {size} auf diesem Computer. Nach dem Löschen werden sie beim nächsten Bedarf erneut heruntergeladen.',
  modelsDelete: 'Modelle löschen',
  modelsConfirm:
    'Transkriptionsmodelle löschen? Eine laufende Transkription wird angehalten. Aufnahmen und Text bleiben.',
  modelsFailed: 'Die Modelle konnten nicht gelöscht werden.',
} satisfies Record<keyof typeof zh, string>
