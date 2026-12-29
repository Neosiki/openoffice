import type { en } from './en'

export const ja = {
  title: '{name} の変更箇所',
  titleCount: '{name} の変更箇所: {count}',
  lead: 'そろえる前のコピーがあるので、文書を閉じたあとでも元に戻せます。「確認済みにする」を押すとコピーを削除します。押さなくても 30 日後に削除します。',
  reading: '変更箇所を読み込んでいます…',
  none: '確認する変更箇所はありません。',
  changedTo: '変更後',

  revertNote: '共通の内容の値はそのままです。',
  openNote: '開いている文書です。開き直すため、元に戻す履歴と AI パネルに入力中の文章が消えます。',
  openNoteNoAi: '開いている文書です。開き直すため、元に戻す履歴が消えます。',
  revert: 'そろえる前に戻す',
  ask: 'そのあとに編集した内容も消えます。',
  askNo: 'キャンセル',
  reverted: 'そろえる前に戻しました。',
  revertedAt: '戻した日時: {when}。',
  undo: '戻すのを取り消す',
  undone: '取り消しました。文書はそろえたあとの内容です。',
  stuck:
    'ファイルは変わりましたが、開いているタブには古い文章が表示されています。閉じてから開き直してください。',

  gone: 'ファイルが見つかりません。名前が変わった可能性があります。最後にそろえる前のコピーを保存できます。',
  exportCopy: 'コピーに名前を付けて保存…',
  exportFailed:
    'そこには保存できませんでした。開いているファイルを避けて、別の名前を選んでください。',

  notReverted: '元に戻せませんでした。',
  notUndone: '取り消せませんでした。',
  whyPassword: 'パスワード付きの文書のため、元に戻せません。',
  whyNoCopy: 'コピーの読み込みまたは作成ができませんでした。',
  whyChangedSince: 'その間に文書が保存されました。確認してからもう一度お試しください。',
  nothing: 'もう戻すものはありません。',

  confirm: '確認済みにする',
} satisfies Record<keyof typeof en, string>
