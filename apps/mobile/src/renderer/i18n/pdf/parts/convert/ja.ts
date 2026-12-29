import type { zh } from './zh'

export const ja = {
  pdfConvertMenu: 'Word・Excel・画像に変換',
  pdfConvertTitle: '別の形式に変換',
  pdfConvertFormat: '形式',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: '画像',
  pdfConvertText: 'テキスト',
  pdfConvertPages: 'ページ',
  pdfConvertAllPages: 'すべて',
  pdfConvertThisPage: 'このページ',
  pdfConvertSomePages: '選択',
  pdfConvertNote:
    'この端末で変換し、外部には送信しません。元のファイルはそのままで、新しいファイルを作成します。複雑なページは見た目が変わることがあります。',
  pdfConvertMarks:
    '手書き、ハイライト、テキストボックス、追加した写真などは、文字として移すページには入りません。一緒に残すには画像に変換してください。',
  pdfConvertTape: 'テープで隠した文字は、新しいファイルではそのまま見えます。',
  pdfConvertMemos: 'メモの内容は新しいファイルに入りません。',
  pdfConvertMakeWord: 'Wordファイルを作成',
  pdfConvertMakeExcel: 'Excelファイルを作成',
  pdfConvertMakePicture: '画像ファイルを作成',
  pdfConvertMakeText: 'テキストファイルを作成',
  pdfConvertNoText: 'スキャンしたページのため文字がありません。先に文字を認識すると変換できます。',
  pdfConvertDenied: 'この文書は内容のコピーが許可されていないため、別の形式に変換できません。',
  pdfConvertAsPictures: '文字に変換できず画像として入れたページ: {pages}',
  pdfConvertLeftOut: '変換できなかったページ: {pages}',
  pdfConvertNoPassword: '作成したファイルにはパスワードが設定されていません。',
} as const satisfies Record<keyof typeof zh, string>
