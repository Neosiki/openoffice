import type { en } from './en'

export const fr = {
  tabMark: 'Quelque chose à voir',

  homeAsking: '{count, plural, one {# question} other {# questions}}',
  homeStopped: '{count, plural, one {# arrêté} other {# arrêtés}}',
  homeMade: '{count, plural, one {# nouveau document} other {# nouveaux documents}}',
  homeWriting: '{count} en cours de rédaction',
} satisfies Record<keyof typeof en, string>
