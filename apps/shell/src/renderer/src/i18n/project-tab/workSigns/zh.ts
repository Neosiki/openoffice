import type { en } from './en'

export const zh = {
  tabMark: '有内容需要查看',

  homeAsking: '{count} 个问题',
  homeStopped: '{count} 个已停止',
  homeMade: '{count} 个新文档',
  homeWriting: '正在撰写 {count} 个',
} satisfies Record<keyof typeof en, string>
