import type { en } from './en'

export const pl = {
  tabMark: 'Coś czeka na Twoją uwagę',

  homeAsking: '{count, plural, one {# pytanie} few {# pytania} many {# pytań}}',
  homeStopped: 'Zatrzymane: {count}',
  homeMade:
    '{count, plural, one {# nowy dokument} few {# nowe dokumenty} many {# nowych dokumentów}}',
  homeWriting: 'W trakcie pisania: {count}',
} satisfies Record<keyof typeof en, string>
