import type { en } from './en'

export const zh = {
  title: '项目对话',
  open: '展开项目对话',
  collapse: '收起项目对话',
  folderGone: '找不到项目的文件夹，因此没有发送。如果你移动了它，请在“设置”中选择新位置。',
} satisfies Record<keyof typeof en, string>
