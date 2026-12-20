import type { zh } from './zh'

export const id = {
  speaker: 'Pembicara {n}',
  minutes: '{minutes} mnt',
  seconds: '{seconds} dtk',
  items: 'Tanda dan memo',
  mark: 'Tanda',
  missing: 'hilang {length}',
  missingWhy: 'hilang {length} ({why})',
  append: 'direkam kemudian',
  pause: 'dijeda',
  call: 'panggilan',
  microphone: 'tidak ada mikrofon',
  sleep: 'komputer tidur',
  recorder: 'galat perekaman',
  system: 'sistem',
  memo: 'Memo',
} satisfies Record<keyof typeof zh, string>
