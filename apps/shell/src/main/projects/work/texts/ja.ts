import type { WorkTexts } from './en'

export const ja: WorkTexts = {
  note: {
    started: '文書 {count} 件の作成を開始しました。',
    made: '{name} を作成しました。',
    madeAsHwpx: '{name} を作成しました。.hwp では作成できなかったため、.hwpx にしました。',
    asking: '{name} について質問が {count} 件あります。',
    stopped: '文書 {count} 件が停止しました。',
    allMade: '新しい文書 {count} 件がすべてできました。',
    answerFailed: '最後の回答を書けませんでした。',
  },
  shell: {
    closingMessage: 'AI がまだ文書を作成しています。',
    closingDetail:
      '残りの文書は {count} 件です。今閉じると作成は停止します。次にアプリを開いたときに再開できます。',
    stopAndClose: '停止して閉じる',
    keepWriting: '作成を続ける',
    notifyAsking: '{name} について質問があります。',
    notifyStopped: '停止した文書: {names}',
    notifyFinished: '新しい文書がすべてできました: {names}',
    moreNames: '{names} ほか {count} 件',
  },
}
