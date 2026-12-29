import type { WorkTexts } from './en'

export const zh: WorkTexts = {
  note: {
    started: '已开始撰写 {count} 个文档。',
    made: '已完成 {name}。',
    madeAsHwpx: '已完成 {name}。无法生成 .hwp，因此保存为 .hwpx。',
    asking: '关于 {name} 有 {count} 个问题。',
    stopped: '{count} 个文档已停止。',
    allMade: '{count} 个新文档已全部完成。',
    answerFailed: '未能写出最后的回答。',
  },
  shell: {
    closingMessage: 'AI 还在撰写文档。',
    closingDetail: '还剩 {count} 个文档。现在关闭会停止撰写，下次打开应用时可以继续。',
    stopAndClose: '停止并关闭',
    keepWriting: '继续撰写',
    notifyAsking: '关于 {name} 有问题要问你。',
    notifyStopped: '已停止：{names}',
    notifyFinished: '新文档已全部完成：{names}',
    moreNames: '{names} 等，另有 {count} 个',
  },
}
