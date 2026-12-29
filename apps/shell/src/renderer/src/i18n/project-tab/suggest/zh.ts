import type { en } from './en'

export const zh = {
  title: '文档中重复出现的值',
  titleCount: '文档中重复出现的值：{count}',
  lead: '加入共用内容后，修改其中一个，应用就会找出各文档中需要统一的位置。这些值是在这台电脑上找到的。',
  reading: '正在查看文档…',
  none: '没有其他在多个文档中重复出现的值。',
  take: '加入“{name}”',
  name: '{value} 的名称',
  used: '{documents} 个文档，{places} 处',
  link: '与 {file} 的“{label}”相同。建立链接后，该单元格变化时应用会通知你。',
  dismiss: '不再显示',
  dismissed: '“{name}”不会再显示。',
  more: '再显示 {count} 个',
  textHint: '地点之类的文字内容可以自行添加。',
  cancel: '取消',
  add: '添加 {count} 个',
} satisfies Record<keyof typeof en, string>
