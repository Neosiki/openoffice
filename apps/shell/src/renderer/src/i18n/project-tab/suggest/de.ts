import type { en } from './en'

export const de = {
  title: 'Werte, die in den Dokumenten mehrfach vorkommen',
  titleCount: 'Werte, die in den Dokumenten mehrfach vorkommen: {count}',
  lead: 'Nehmen Sie sie in die gemeinsamen Inhalte auf. Ändern Sie dann einen, findet die App die Stellen zum Angleichen. Gefunden wurden sie auf diesem PC.',
  reading: 'Dokumente werden durchgesehen…',
  none: 'Es gibt keinen weiteren Wert, der in mehreren Dokumenten vorkommt.',
  take: '„{name}“ aufnehmen',
  name: 'Name für {value}',
  used: '{documents, plural, one {# Dokument} other {# Dokumente}}, {places, plural, one {# Stelle} other {# Stellen}}',
  link: 'Gleich wie „{label}“ in {file}. Verknüpfen Sie beides, und die App meldet, wenn sich die Zelle ändert.',
  dismiss: 'Nicht mehr anzeigen',
  dismissed: '„{name}“ wird nicht mehr angezeigt.',
  more: '{count} weitere anzeigen',
  textHint: 'Text wie einen Ort können Sie selbst hinzufügen.',
  cancel: 'Abbrechen',
  add: '{count, plural, one {# Wert} other {# Werte}} hinzufügen',
} satisfies Record<keyof typeof en, string>
