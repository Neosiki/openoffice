import type { en } from './en'

export const zh = {
  changed: '你把“{name}”改成了 {value}。',
  changedMore: '你把“{name}”改成了 {value}，另外还改了 {count} 个值。',
  left: '“{project}”的另外 {documents} 个文档中还有 {places} 处旧内容。',
  linkDiffers: '它与 {file} 的“{label}”不同。',
  linkDiffersFile: '它与 {file} 中的不同。',
  align: '查看待统一的位置',
  keep: '仅此文档不同',
  openFile: '打开 {file}',
  close: '关闭',
  line: '此文档中更改的共用内容',
  reach: '按 {key} 可转到此提示。',
} satisfies Record<keyof typeof en, string>
