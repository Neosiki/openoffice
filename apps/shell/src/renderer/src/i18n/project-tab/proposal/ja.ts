import type { en } from './en'

export const ja = {
  title: '共通の内容の変更',
  lead: 'チェックしたものだけが変わります。文書は、そろえるまで変わりません。',
  isNew: '新規:',
  becomes: '変更後',
  from: 'AI が読んだ場所: {file}',
  changedSince: 'この提案のあとに、今の値が変わりました。',
  goneSince: 'この提案のあとに、共通の内容から外されました。選ぶと新しく追加します。',
  apply: '変更してそろえる箇所を表示',
  add: '共通の内容に追加',
  dismiss: '見送る',

  applied: '反映済み',
  dismissed: '見送り',
  leftOut: '対象外',
  tickedOnly: 'チェックしたものだけを反映しました。',
  unknown: 'この提案は、作成した PC でのみ表示できます。',
} satisfies Record<keyof typeof en, string>
