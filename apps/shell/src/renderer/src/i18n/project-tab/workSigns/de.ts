import type { en } from './en'

export const de = {
  tabMark: 'Hier wartet etwas auf Sie',

  homeAsking: '{count, plural, one {# Frage} other {# Fragen}}',
  homeStopped: '{count} angehalten',
  homeMade: '{count, plural, one {# neues Dokument} other {# neue Dokumente}}',
  homeWriting: '{count} in Arbeit',
} satisfies Record<keyof typeof en, string>
