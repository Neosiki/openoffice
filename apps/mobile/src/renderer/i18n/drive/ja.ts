import type { zh } from './zh'

export const ja = {
  driveTitle: 'Google ドライブ',
  drivePick: 'Google ドライブから選ぶ',
  driveSearch: '選んだファイルを検索',
  driveEmpty:
    'まだファイルがありません。「Google ドライブから選ぶ」を押してファイルを選んでください。',
  driveNoMatches: '一致するファイルがありません。',
  driveLoadMore: 'さらに表示',
  driveGoogle: 'Google 形式',
  driveReadOnly: '閲覧のみ',
  driveUnsupported: 'このアプリでは開けない形式です。',
  driveErrNotConnected: 'Google ドライブとの接続が切れました。設定でもう一度接続してください。',
  driveErrNotFound: 'ファイルが見つかりません。削除されたか、このアカウントでは表示できません。',
  driveErrForbidden: 'このアカウントにはこのファイルをダウンロードする権限がありません。',
  driveErrTooLarge: 'ファイルが大きすぎて開けません。',
  driveErrRateLimit: 'Google がリクエストを一時的に制限しています。少し待ってからお試しください。',
  driveErrNetwork: 'Google ドライブに接続できませんでした。インターネット接続を確認してください。',
  driveFailDenied: 'Google に許可されなかったため、接続できませんでした。',
  driveFailScope:
    'ドライブへのアクセスにチェックが入っていなかったため、接続できませんでした。もう一度接続し、ドライブの項目にチェックを入れてください。',
  driveFailTraining: '先に上のモデルの学習の項目にチェックを入れてください。',
  driveConnect: 'Google ドライブに接続',
  driveDisconnect: '接続を解除',
  driveExpired:
    'Google が接続を終了しました。アクセス権が取り消されたか、ログインの有効期限が切れました。もう一度接続してください。',
  driveAiAccess: 'AI がドライブのファイルを探して読む',
  driveTrainingTitle: 'ドライブのファイルを AI で使う前に',
  driveTrainingAck: 'ドライブのファイルと一緒に使う AI アカウントで、モデルの学習をオフにしました',
  driveAskChanged: '「{name}」は開いた後に Google ドライブで変更されました。',
  driveAskReadOnly: 'Google ドライブで「{name}」を編集する権限がありません。',
  driveAskGone: '「{name}」は Google ドライブにないか、このアカウントでは表示できません。',
  driveOverwrite: 'ドライブのファイルを上書き',
  driveCopy: 'コピーをドライブに保存',
  driveCopySuffix: 'コピー',
  driveSavedOffice:
    '「{name}」は Google ドキュメントなので、そのまま残しました。変更は Google ドライブに「{copyName}」として保存しました。',
  driveSavedCopy: '変更を Google ドライブに「{copyName}」として保存しました。',
  driveFreeAi:
    '無料の AI 接続は受け取った内容を学習に使うことがあるため、ドライブのファイルは送りません。先に別の AI を選んでください',
  driveSolarFree:
    'Solar Free のデータ活用への同意がオンの間は、Google ドライブのファイルを Solar Free に送りません。設定 → AI で同意をオフにするか、別の AI を選んでください',
  driveOffHint: '接続すると、選んだファイルを開いて保存できます',
  driveNote:
    'Google の画面で選んだファイルだけがここに表示されます。保存するとドライブに反映されます。',
  driveSaveOffice: '保存すると Office ファイルになります',
  driveWaiting: 'アップロード待ち',
  driveKeptHere: 'この端末にだけ保存',
  driveAdded: '一覧に追加したファイル: {count} 件',
  driveErrDisk: 'ファイルをこの端末に保存できませんでした。',
  driveNoPlay: 'この端末には Google Play 開発者サービスがないため、接続できません。',
  driveDesc:
    'ドライブで選んだファイルを開いて編集し、保存するとドライブに反映します。アプリが見られるのは選んだファイルだけです。',
  driveTrainingBody:
    'Google は、ドライブのファイルをモデルの学習に使う AI へ送ることを認めていません。ChatGPT の個人プランは、設定 → データ コントロールの「すべての人のためにモデルを改善する」で学習をオフにしてください。API キーで使う AI は、初期設定では学習しません。無料の AI にはドライブのファイルを送りません。',
  driveAiAccessDesc:
    'ここで選んだファイルだけを読み、読んだ内容は使用中の AI に送られます。ファイルの変更や削除はできません。',
  driveConnection: '接続',
  driveDisconnectNote:
    'この端末の接続だけを解除します。ほかの端末の接続はそのままです。アプリのアクセスをすべて取り消すには、Google アカウントのサードパーティ接続から削除してください。',
  driveCopies: 'この端末のコピー',
  driveCopiesHint: 'まだアップロードしていない文書は消しません',
  driveClear: '消去',
  driveChangedTitle: 'ドライブのファイルが変更されています',
  driveAskDetail: '変更はこの端末に保存されています。ドライブはどうしますか？',
  driveKeep: 'この端末にだけ保存',
  driveUploadFailed:
    '「{name}」を Google ドライブにアップロードできませんでした。変更はこの端末に保存されており、アプリが再試行します。',
  driveHelp1:
    '設定 → Google ドライブ で [Google ドライブに接続] を押します。先に AI の学習に関する項目を確認します。',
  driveHelp2:
    'フォルダータブの Google ドライブ で [Google ドライブから選ぶ] を押すと、Google の画面が開きます。アプリが見られるのはそこで選んだファイルだけで、一度選んだファイルは次から一覧ですぐ開けます。',
  driveHelp3:
    '保存すると、ドライブのファイルも変わります。インターネットがないときはこの端末に保存し、あとでアプリがアップロードします。開いたあとにドライブのファイルが変更されていたら、上書きする前に確認します。',
  driveHelp4:
    'Google ドキュメント・スプレッドシート・スライドは Office ファイルとして開きます。保存すると、元のファイルはそのままで、ドライブに新しい Office ファイルを作ります。',
} satisfies Record<keyof typeof zh, string>
