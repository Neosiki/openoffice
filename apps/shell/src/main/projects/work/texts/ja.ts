import type { WorkTexts } from './en'

export const ja: WorkTexts = {
  note: {
    started: '文書 {count} 件の作成を開始しました。',
    made: '{name} を作成しました。',
    madeAsHwpx: '{name} を作成しました。.hwp では作成できなかったため、.hwpx にしました。',
    asking: '{name} について質問が {count} 件あります。',
    stopped: '文書 {count} 件が停止しました。',
    stoppedCannot: '文書 {count} 件は今の状態では変更できないため、停止しました。',
    allMade: '新しい文書 {count} 件がすべてできました。',
    startedChanging: '文書 {count} 件の修正を開始しました。',
    changed: '{name} の {count} か所を修正しました。',
    leftAsWritten: '{name} でご自身が編集した {count} か所は、そのまま残しました。',
    nothingToChange: '{name} に変更が必要な箇所はありませんでした。',
    allChanged: '文書 {count} 件をすべて修正しました。',
    allDone: '文書 {count} 件がすべて完了しました。',
    waitsUnsaved: '{name} に保存していない変更があるため待っています。保存すると続けます。',
    waitsHeld: '別のプログラムが {name} を開いているため待っています。閉じると続けます。',
    waitsDetached:
      '{name} が別のウィンドウで開いているため待っています。そのウィンドウを閉じると続けます。',
    waitsAiBusy: '{name} のタブで AI が回答中のため待っています。回答が終わると続けます。',
    waitsRecovery:
      '{name} に復元できる内容があるため待っています。文書を開いてどうするか決めると続けます。',
    waitsSameDocument: '{name} は、同じ文書に対する別の作業が終わるのを待っています。',
    answerFailed: '最後の回答を書けませんでした。',
    reflectOne: '{name} の変更を反映',
    reflectMany: '{count} 件の資料の変更を反映',
  },
  shell: {
    closingMessage: 'まだ終わっていない文書があります。',
    closingDetail:
      '残りの文書は {count} 件です。今閉じると停止します。次にアプリを開いたときに再開できます。',
    stopAndClose: '停止して閉じる',
    keepWriting: '作業を続ける',
    notifyAsking: '{name} について質問があります。',
    notifyStopped: '停止した文書: {names}',
    notifyFinished: '新しい文書がすべてできました: {names}',
    notifyDone: '文書がすべて完了しました: {names}',
    moreNames: '{names} ほか {count} 件',
  },
}
