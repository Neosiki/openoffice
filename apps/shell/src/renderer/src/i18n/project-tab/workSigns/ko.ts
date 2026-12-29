import type { en } from './en'

export const ko = {
  tabMark: '볼 것이 있습니다',

  homeAsking: '물어볼 것 {count}',
  homeStopped: '멈춤 {count}',
  homeMade: '새 문서 {count}',
  homeWriting: '쓰는 중 {count}',
} satisfies Record<keyof typeof en, string>
