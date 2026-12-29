import type { en } from './en'

export const it = {
  tabMark: 'C’è qualcosa da vedere',

  homeAsking: '{count, plural, one {# domanda} other {# domande}}',
  homeStopped: '{count, plural, one {# interrotto} other {# interrotti}}',
  homeMade: '{count, plural, one {# nuovo documento} other {# nuovi documenti}}',
  homeWriting: '{count} in scrittura',
} satisfies Record<keyof typeof en, string>
