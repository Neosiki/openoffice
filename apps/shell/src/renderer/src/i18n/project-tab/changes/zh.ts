import type { en } from './en'

export const zh = {
  title: '{name} 中已修改的位置',
  titleCount: '{name} 中已修改的位置：{count}',
  lead: '应用保留了每次修改之前的副本，关闭文档后也可以还原。点击“确认完毕”会删除副本；不点击，30 天后也会删除。',
  reading: '正在读取已修改的位置…',
  none: '没有需要确认的修改。',
  changedTo: '已改为',

  revertNote: '共用内容的值保持不变。',
  openNote: '这个文档正打开着。它会重新打开，撤销记录和 AI 面板中正在输入的内容会消失。',
  openNoteNoAi: '这个文档正打开着。它会重新打开，撤销记录会消失。',
  revert: '还原',
  ask: '之后编辑的内容也会消失。',
  askNo: '取消',
  reverted: '已还原到修改之前。',
  revertedAt: '已还原：{when}。',
  undo: '撤销还原',
  undone: '已撤销还原，文档重新采用修改后的内容。',
  stuck: '文件已修改，但打开的标签页仍显示旧文字。请关闭后重新打开。',

  gone: '找不到文件，它可能已改名。你可以取出最后一次修改之前的副本。',
  exportCopy: '副本另存为…',
  exportFailed: '无法保存到那里。请换一个名称，且不要选择已打开的文件。',

  notReverted: '未能还原。',
  notUndone: '未能撤销还原。',
  whyPassword: '文档设有密码，因此无法还原。',
  whyNoCopy: '无法读取或创建副本。',
  whyChangedSince: '文档在此期间被保存过。请查看后再试一次。',
  nothing: '已没有可以还原的内容。',

  confirm: '确认完毕',
} satisfies Record<keyof typeof en, string>
