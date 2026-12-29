import type { en } from './en'

export const zh = {
  settings: '设置',
  back: '返回文档列表',
  readFailed: '无法读取此项目。',
  tryAgain: '重试',
  newer: '这些共用内容由更新版本的 GenOffice 写入，在这里只能查看。要修改，请更新应用。',
  unwritable: '无法写入此文件夹，因此不能更改共用内容和文档列表。',
  failedMissing: '操作未完成：该项已不存在。',
  failedUnwritable: '无法写入此文件夹，因此没有保存。',
  failedNewer: '共用内容由更新版本的 GenOffice 写入，因此没有保存。',
  failedFull: '共用内容已满，请先移除不用的项。',
  failed: '操作未完成。请重试。',
} satisfies Record<keyof typeof en, string>
