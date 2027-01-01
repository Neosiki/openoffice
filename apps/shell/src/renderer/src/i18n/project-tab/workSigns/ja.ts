import type { en } from './en'

export const ja = {
  tabMark: '確認することがあります',

  homeAsking: '質問 {count} 件',
  homeStopped: '停止 {count} 件',
  homeMade: '新しい文書 {count} 件',
  homeWriting: '進行中 {count} 件',
} satisfies Record<keyof typeof en, string>
