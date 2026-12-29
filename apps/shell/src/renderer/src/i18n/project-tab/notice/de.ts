import type { en } from './en'

export const de = {
  changed: 'Sie haben „{name}“ in {value} geändert.',
  changedMore:
    'Sie haben „{name}“ in {value} geändert, dazu {count, plural, one {# weiteren Wert} other {# weitere Werte}}.',
  left: 'In „{project}“ {documents, plural, one {enthält noch # anderes Dokument} other {enthalten noch # andere Dokumente}} an {places, plural, one {# Stelle} other {# Stellen}} den alten Inhalt.',
  linkDiffers: 'Das weicht von „{label}“ in {file} ab.',
  linkDiffersFile: 'Das weicht von {file} ab.',
  align: 'Stellen zum Angleichen anzeigen',
  keep: 'Nur in diesem Dokument',
  openFile: '{file} öffnen',
  close: 'Schließen',
  line: 'In diesem Dokument geänderte gemeinsame Inhalte',
  reach: 'Mit {key} gelangen Sie zu dieser Meldung.',
} satisfies Record<keyof typeof en, string>
