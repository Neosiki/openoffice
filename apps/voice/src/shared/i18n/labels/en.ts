import type { zh } from './zh'

export const en = {
  speaker: 'Speaker {n}',
  minutes: '{minutes} min',
  seconds: '{seconds} s',
  items: 'Marks and memos',
  mark: 'Mark',
  missing: '{length} missing',
  missingWhy: '{length} missing ({why})',
  append: 'recorded later',
  pause: 'paused',
  call: 'call',
  microphone: 'no microphone',
  sleep: 'computer asleep',
  recorder: 'recording error',
  system: 'system',
  memo: 'Memo',
} satisfies Record<keyof typeof zh, string>
