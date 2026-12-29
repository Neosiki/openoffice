import type { en } from './en'

export const nl = {
  tabMark: 'Er is iets te bekijken',

  homeAsking: '{count, plural, one {# vraag} other {# vragen}}',
  homeStopped: '{count} gestopt',
  homeMade: '{count, plural, one {# nieuw document} other {# nieuwe documenten}}',
  homeWriting: 'Bezig met {count}',
} satisfies Record<keyof typeof en, string>
