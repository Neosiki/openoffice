import type { en } from './en'

export const cs = {
  title: 'Nastavení',
  general: 'Obecné',
  folder: 'Složka',
  switches: 'Co AI čte a co si pamatuje',
  gone: 'Tento projekt už v seznamu není. Jeho složku můžete znovu přidat na kartě Domů v části Projekty.',
  list: 'Seznam projektů',

  homeOld: '{count, plural, one {# staré místo} few {# stará místa} other {# starých míst}}',
  homeToConfirm:
    '{count, plural, one {# dokument} few {# dokumenty} other {# dokumentů}} ke kontrole',
} satisfies Record<keyof typeof en, string>
