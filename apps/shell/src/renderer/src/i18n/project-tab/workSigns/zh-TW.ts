import type { en } from './en'

export const zhTW = {
  tabMark: '有內容需要查看',

  homeAsking: '{count} 個問題',
  homeStopped: '{count} 份已停止',
  homeMade: '{count} 份新文件',
  homeWriting: '正在處理 {count} 份',
} satisfies Record<keyof typeof en, string>
