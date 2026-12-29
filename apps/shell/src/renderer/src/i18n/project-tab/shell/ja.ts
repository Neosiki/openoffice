import type { en } from './en'

export const ja = {
  settings: '設定',
  back: '文書の一覧へ',
  readFailed: 'プロジェクトを読み込めませんでした。',
  tryAgain: '再試行',
  newer:
    'より新しいバージョンの GenOffice で書かれた共通の内容です。ここでは見ることだけできます。変更するにはアプリを更新してください。',
  unwritable: 'このフォルダーに書き込めないため、共通の内容と文書の一覧は変更できません。',
  failedMissing: '実行できませんでした。その項目はもうありません。',
  failedUnwritable: 'このフォルダーに書き込めないため、保存できませんでした。',
  failedNewer:
    'より新しいバージョンの GenOffice で書かれた共通の内容のため、保存できませんでした。',
  failedFull: '共通の内容はこれ以上追加できません。使わないものを先に外してください。',
  failed: '実行できませんでした。もう一度お試しください。',
} satisfies Record<keyof typeof en, string>
