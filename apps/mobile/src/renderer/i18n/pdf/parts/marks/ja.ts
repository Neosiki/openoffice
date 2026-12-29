import type { zh } from './zh'

export const ja = {
  pdfMarksTitle: '目次としおり',
  pdfMarksPages: 'ページ',
  pdfMarksContents: '目次',
  pdfMarksBookmarks: 'しおり',
  pdfMarksToggle: 'このページにしおり',
  pdfMarksAdd: 'このページにしおりを付ける',
  pdfMarksNone: 'しおりはまだありません',
  pdfMarksReading: 'しおりを読み込み中…',
  pdfMarksReadFailed: 'このファイルのしおりを読み込めませんでした',
  pdfMarksName: '名前',
  pdfMarksMore: '{title} のその他の操作',
  pdfMarksEdit: '目次を編集',
  pdfMarksAddHere: '今のページを目次に入れる',
  pdfMarksPointHere: 'このページを指すようにする',
  pdfMarksDeeper: '1 段内側へ',
  pdfMarksHigher: '1 段外側へ',
  pdfMarksInsertBelow: '下に入れる',
  pdfMarksMove: '{title} を移動',
  pdfMarksFixed: 'この目次は編集できません。Web アドレスを開く項目や、別の動作をする項目があります',
} as const satisfies Record<keyof typeof zh, string>
