import type { en } from './en'

export const nl = {
  title: 'Instellingen',
  general: 'Algemeen',
  folder: 'Map',
  switches: 'Wat AI leest en onthoudt',
  gone: 'Dit project staat niet meer in de lijst. Je kunt de map weer toevoegen op Start, onder Projecten.',
  list: 'Lijst met projecten',

  homeOld: '{count, plural, one {# oude plek} other {# oude plekken}}',
  homeToConfirm: '{count, plural, one {# document} other {# documenten}} te controleren',
} satisfies Record<keyof typeof en, string>
