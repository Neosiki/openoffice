import type { zh } from './zh'

export const zhTW = {
  speaker: '說話者 {n}',
  minutes: '{minutes} 分',
  seconds: '{seconds} 秒',
  items: '標記和備忘',
  mark: '標記',
  missing: '缺 {length}',
  missingWhy: '缺 {length}（{why}）',
  append: '之後接著錄音',
  pause: '暫停',
  call: '來電',
  microphone: '沒有麥克風',
  sleep: '電腦睡眠',
  recorder: '錄音出錯',
  system: '系統',
  memo: '備忘',
} satisfies Record<keyof typeof zh, string>
