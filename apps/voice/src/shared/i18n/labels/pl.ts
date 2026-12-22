import type { zh } from './zh'

export const pl = {
  speaker: 'Osoba {n}',
  minutes: '{minutes} min',
  seconds: '{seconds} s',
  items: 'Znaczniki i zapiski',
  mark: 'Znacznik',
  missing: 'brak {length}',
  missingWhy: 'brak {length} ({why})',
  append: 'nagrano później',
  pause: 'wstrzymano',
  call: 'połączenie',
  microphone: 'brak mikrofonu',
  sleep: 'komputer uśpiony',
  recorder: 'błąd nagrywania',
  system: 'system',
  memo: 'Zapisek',
} satisfies Record<keyof typeof zh, string>
