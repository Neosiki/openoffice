import type { en } from './en'

export const zh = {
  title: '设置',
  general: '常规',
  folder: '文件夹',
  switches: 'AI 读取和记录的内容',
  gone: '此项目已不在列表中。可以在主页的“项目”中重新添加它的文件夹。',
  list: '项目列表',

  homeOld: '{count} 处旧内容',
  homeToConfirm: '{count} 个文档待确认',
} satisfies Record<keyof typeof en, string>
