import type { WorkTexts } from './en'

export const zhTW: WorkTexts = {
  note: {
    started: '已開始撰寫 {count} 份文件。',
    made: '已完成 {name}。',
    madeAsHwpx: '已完成 {name}。無法產生 .hwp，因此儲存為 .hwpx。',
    asking: '關於 {name} 有 {count} 個問題。',
    stopped: '{count} 份文件已停止。',
    allMade: '{count} 份新文件已全部完成。',
    answerFailed: '未能寫出最後的回答。',
  },
  shell: {
    closingMessage: 'AI 還在撰寫文件。',
    closingDetail: '還剩 {count} 份文件。現在關閉會停止撰寫，下次開啟應用程式時可以繼續。',
    stopAndClose: '停止並關閉',
    keepWriting: '繼續撰寫',
    notifyAsking: '關於 {name} 有問題要問你。',
    notifyStopped: '已停止：{names}',
    notifyFinished: '新文件已全部完成：{names}',
    moreNames: '{names} 等，另有 {count} 份',
  },
}
