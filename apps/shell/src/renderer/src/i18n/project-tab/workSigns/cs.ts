import type { en } from './en'

export const cs = {
  tabMark: 'Něco tu na vás čeká',

  homeAsking: '{count, plural, one {# otázka} few {# otázky} other {# otázek}}',
  homeStopped: 'Zastaveno: {count}',
  homeMade:
    '{count, plural, one {# nový dokument} few {# nové dokumenty} other {# nových dokumentů}}',
  homeWriting: 'Rozpracováno: {count}',
} satisfies Record<keyof typeof en, string>
