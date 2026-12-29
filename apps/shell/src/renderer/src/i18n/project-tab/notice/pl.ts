import type { en } from './en'

export const pl = {
  changed: 'Zmieniono „{name}” na {value}.',
  changedMore:
    'Zmieniono „{name}” na {value} i jeszcze {count, plural, one {# wartość} few {# wartości} many {# wartości}}.',
  left: 'W projekcie „{project}” stara treść jest jeszcze w {documents, plural, one {# innym dokumencie} few {# innych dokumentach} many {# innych dokumentach}} ({places, plural, one {# miejsce} few {# miejsca} many {# miejsc}}).',
  linkDiffers: 'To co innego niż „{label}” w {file}.',
  linkDiffersFile: 'To co innego niż w {file}.',
  align: 'Pokaż miejsca do ujednolicenia',
  keep: 'Tylko w tym dokumencie',
  openFile: 'Otwórz {file}',
  close: 'Zamknij',
  line: 'Wspólne treści zmienione w tym dokumencie',
  reach: 'Naciśnij {key}, aby przejść do tego komunikatu.',
} satisfies Record<keyof typeof en, string>
