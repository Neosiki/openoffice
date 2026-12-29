import type { en } from './en'

export const ja = {
  title: '設定',
  general: '一般',
  folder: 'フォルダー',
  switches: 'AI が読むものと記録するもの',
  gone: 'このプロジェクトはもう一覧にありません。ホームの「プロジェクト」でフォルダーを追加し直せます。',
  list: 'プロジェクトの一覧',

  homeOld: '古い内容 {count} か所',
  homeToConfirm: '確認する文書 {count} 件',
} satisfies Record<keyof typeof en, string>
