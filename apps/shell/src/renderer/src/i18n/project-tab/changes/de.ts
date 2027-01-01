import type { en } from './en'

export const de = {
  title: 'Geänderte Stellen in {name}',
  titleCount: 'Geänderte Stellen in {name}: {count}',
  lead: 'Die App hat vor jeder Änderung eine Kopie behalten. So können Sie sie auch nach dem Schließen des Dokuments zurücknehmen. „Prüfung abgeschlossen“ löscht die Kopien. Nach 30 Tagen werden sie ohnehin gelöscht.',
  reading: 'Geänderte Stellen werden gelesen…',
  none: 'Es gibt keine geänderten Stellen zu prüfen.',
  changedTo: 'wurde zu',

  revertNote: 'Die gemeinsamen Inhalte behalten ihren Wert.',
  openNote:
    'Dieses Dokument ist geöffnet. Es wird neu geöffnet. Dabei gehen der Rückgängig-Verlauf und Ihr angefangener Text im KI-Bereich verloren.',
  openNoteNoAi:
    'Dieses Dokument ist geöffnet. Es wird neu geöffnet. Dabei geht der Rückgängig-Verlauf verloren.',
  revert: 'Zurücknehmen',
  ask: 'Was danach bearbeitet wurde, geht ebenfalls verloren.',
  askNo: 'Abbrechen',
  reverted: 'Das Dokument ist wieder wie vor der Änderung.',
  revertedAt: 'Zurückgenommen: {when}.',
  undo: 'Zurücknehmen rückgängig machen',
  undone: 'Die Änderungen sind wieder im Dokument.',
  stuck:
    'Die Datei ist geändert, aber der geöffnete Tab zeigt noch den alten Text. Schließen Sie ihn und öffnen Sie das Dokument erneut.',

  gone: 'Die Datei wurde nicht gefunden. Vielleicht wurde sie umbenannt. Sie können die Kopie von vor der letzten Änderung speichern.',
  exportCopy: 'Kopie speichern unter…',
  exportFailed:
    'Dort konnte nicht gespeichert werden. Wählen Sie einen anderen Namen und keine geöffnete Datei.',

  notReverted: 'Das Zurücknehmen ging nicht.',
  notUndone: 'Das erneute Angleichen ging nicht.',
  whyPassword: 'Das Dokument hat ein Kennwort und lässt sich daher nicht zurücksetzen.',
  whyNoCopy: 'Die Kopie konnte nicht gelesen oder angelegt werden.',
  whyChangedSince:
    'Das Dokument wurde inzwischen gespeichert. Sehen Sie es sich an und versuchen Sie es erneut.',
  nothing: 'Es gibt nichts mehr zurückzunehmen.',

  confirm: 'Prüfung abgeschlossen',
} satisfies Record<keyof typeof en, string>
