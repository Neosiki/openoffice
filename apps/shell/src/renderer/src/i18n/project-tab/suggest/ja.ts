import type { en } from './en'

export const ja = {
  title: '複数の文書に繰り返し出てくる値',
  titleCount: '複数の文書に繰り返し出てくる値: {count}',
  lead: '共通の内容に入れておくと、1 つ変えたときにそろえる箇所をアプリが探します。この PC の中で見つけたものです。',
  reading: '文書を調べています…',
  none: '複数の文書に繰り返し出てくる値は、ほかにありません。',
  take: '「{name}」を入れる',
  name: '{value} の名前',
  used: '{documents} 文書、{places} か所',
  link: '{file} の「{label}」と同じです。リンクしておくと、そのセルが変わったときにお知らせします。',
  dismiss: '今後表示しない',
  dismissed: '「{name}」は今後表示しません。',
  more: 'さらに {count} 個を表示',
  textHint: '場所のような文字の内容は、自分で追加できます。',
  cancel: 'キャンセル',
  add: '{count} 個を追加',
} satisfies Record<keyof typeof en, string>
