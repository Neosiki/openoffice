import type { zh } from './zh'

export const ru = {
  speaker: 'Говорящий {n}',
  minutes: '{minutes} мин',
  seconds: '{seconds} с',
  items: 'Метки и пометки',
  mark: 'Метка',
  missing: 'пропуск {length}',
  missingWhy: 'пропуск {length} ({why})',
  append: 'записано позже',
  pause: 'пауза',
  call: 'звонок',
  microphone: 'нет микрофона',
  sleep: 'спящий режим',
  recorder: 'ошибка записи',
  system: 'система',
  memo: 'Пометка',
} satisfies Record<keyof typeof zh, string>
