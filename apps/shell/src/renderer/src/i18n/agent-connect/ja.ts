import type { zh } from './zh'

export const ja = {
  title: '他の AI プログラムから GenOffice を使う',
  who: 'ここでは他の AI プログラムが GenOffice を使います。',
  desc: 'Claude Desktop、Claude Code、Codex などの AI プログラムが、GenOffice で文書を作成・読み取り・編集します。[接続] を押すと、そのプログラムの設定ファイルに GenOffice を追加します。',
  empty:
    'この PC で AI プログラムが見つかりませんでした。プログラムをインストールして一度起動してからこの画面を開き直すか、下の「手動で設定」を使ってください。',
  stateConnected: '接続済み',
  stateNotConnected: '未接続',
  stateUpdate: '接続済み · 更新あり',
  stateOccupied: '別のプログラムが同じ名前（ieumoffice）を使っています',
  stateManual: 'アプリはこの設定ファイルを変更できないため、手動で追加してください',
  connect: '接続',
  disconnect: '接続を解除',
  update: '更新',
  replace: '置き換える',
  copySnippet: '追加する内容をコピー',
  confirmConnect: '{path} に GenOffice の項目を追加します。',
  confirmConnectSkill:
    '{path} に GenOffice の項目を追加し、{skills} にスキルをインストールします。',
  confirmReplace:
    'この名前は今 {command} を起動します。置き換えると、この項目は GenOffice を起動するようになります。',
  confirmDisconnect: '{path} から GenOffice の項目を削除します。スキルはそのまま残ります。',
  doneRestart:
    '接続しました。{app} を完全に終了してから起動し直すと、GenOffice のツールが表示されます。',
  doneNewChat:
    '接続しました。{app} で新しいチャット（または新しいウィンドウ）を開くと、GenOffice のツールが表示されます。',
  doneRemoved: '{app} から GenOffice を削除しました。',
  failed: '変更できませんでした: {error}',
  checkTitle: '接続を確認',
  checkDesc: 'AI プログラムと同じように GenOffice サーバーを一度起動し、応答するかを確かめます。',
  checkRun: '確認',
  checkRunning: '確認しています…',
  checkOk: 'GenOffice サーバーが応答しました · ツール {n} 個',
  checkTimeout:
    '30 秒たっても応答がありませんでした。PC が混み合っている場合は、少し待ってからもう一度試してください。',
  checkFailed: 'サーバーを起動できませんでした: {detail}',
  tryTitle: 'まず試してみる言葉',
  tryDesc: '接続したプログラムで新しいチャットを開き、こう話しかけてみてください。',
  guideLink: 'プログラムごとの案内を見る',
  manualToggle: '手動で設定',
  manualDesc: '一覧にないプログラムを使うときや、設定を自分で入力したいときに使います。',
  manualSkillTitle: 'スキルだけをインストール',
  manualMcpTitle: 'MCP 設定をコピー',
} satisfies Record<keyof typeof zh, string>
