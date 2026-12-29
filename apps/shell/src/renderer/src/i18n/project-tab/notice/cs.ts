import type { en } from './en'

export const cs = {
  changed: 'Změnili jste „{name}“ na {value}.',
  changedMore:
    'Změnili jste „{name}“ na {value} a ještě {count, plural, one {# hodnotu} few {# hodnoty} other {# hodnot}}.',
  left: 'V projektu „{project}“ je starý obsah ještě v {documents, plural, one {# dalším dokumentu} few {# dalších dokumentech} other {# dalších dokumentech}} ({places, plural, one {# místo} few {# místa} other {# míst}}).',
  linkDiffers: 'Liší se to od „{label}“ v {file}.',
  linkDiffersFile: 'Liší se to od {file}.',
  align: 'Zobrazit místa ke sjednocení',
  keep: 'Jen v tomto dokumentu',
  openFile: 'Otevřít {file}',
  close: 'Zavřít',
  line: 'Společný obsah změněný v tomto dokumentu',
  reach: 'Stisknutím {key} přejdete na tuto zprávu.',
} satisfies Record<keyof typeof en, string>
