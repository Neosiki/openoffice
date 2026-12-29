import type { zh } from './zh'

export const ja = {
  pdfRecordTool: '録音',
  pdfRecordHint: '書いた文字に時刻も残ります',
  pdfRecordPause: '一時停止',
  pdfRecordFinish: '終了',
  pdfRecordBusy: '録音ノートを録音中です。その録音を終えてから始めてください。',
  pdfRecordAdded: '録音を文書に入れました · {time}、{size}',
  pdfRecordFailed:
    '録音を文書に入れられませんでした。ホームの「保存していない録音」に残っています。',
  pdfRecordListen: '録音を聞く',
  pdfRecordList: '録音の一覧',
  pdfRecordMore: '{name}のその他の操作',
  pdfRecordDeleted: '録音を削除しました。保存すると、ファイルからも音が消えます。',
} as const satisfies Record<keyof typeof zh, string>
