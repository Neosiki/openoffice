import type { en } from './en'

export const zh = {
  title: '更改共用内容',
  lead: '只更改勾选的项。文档要等你统一后才会改变。',
  isNew: '新增：',
  becomes: '改为',
  from: 'AI 读取自 {file}',
  changedSince: '提出建议之后，当前的值发生了变化。',
  goneSince: '提出建议之后，它已从共用内容中移除。勾选后会重新添加。',
  apply: '更改并查看待统一的位置',
  add: '添加到共用内容',
  dismiss: '忽略',

  applied: '已采用',
  dismissed: '已忽略',
  leftOut: '未采用',
  tickedOnly: '只采用了勾选的项。',
  unknown: '这条建议只能在提出它的电脑上查看。',
} satisfies Record<keyof typeof en, string>
