import type { zh } from './zh'

export const ja = {
  speaker: '話者 {n}',
  minutes: '{minutes}分',
  seconds: '{seconds}秒',
  items: 'マークとメモ',
  mark: 'マーク',
  missing: '{length}欠落',
  missingWhy: '{length}欠落（{why}）',
  append: '続けて録音',
  pause: '一時停止',
  call: '通話',
  microphone: 'マイクなし',
  sleep: 'スリープ',
  recorder: '録音エラー',
  system: 'システム',
  memo: 'メモ',
} satisfies Record<keyof typeof zh, string>
