import type { en } from './en'

export const de = {
  title: 'Einstellungen',
  general: 'Allgemein',
  folder: 'Ordner',
  switches: 'Was die KI liest und sich merkt',
  gone: 'Dieses Projekt ist nicht mehr in der Liste. Den Ordner können Sie auf „Start“ unter „Projekte“ wieder hinzufügen.',
  list: 'Projektliste',

  homeOld: '{count, plural, one {# alte Stelle} other {# alte Stellen}}',
  homeToConfirm: '{count, plural, one {# Dokument} other {# Dokumente}} zu prüfen',
} satisfies Record<keyof typeof en, string>
