import type { zh } from './zh'

export const pt = {
  speaker: 'Pessoa {n}',
  minutes: '{minutes} min',
  seconds: '{seconds} s',
  items: 'Marcas e anotações',
  mark: 'Marca',
  missing: 'faltam {length}',
  missingWhy: 'faltam {length} ({why})',
  append: 'gravado depois',
  pause: 'em pausa',
  call: 'chamada',
  microphone: 'sem microfone',
  sleep: 'computador suspenso',
  recorder: 'erro de gravação',
  system: 'sistema',
  memo: 'Anotação',
} satisfies Record<keyof typeof zh, string>
