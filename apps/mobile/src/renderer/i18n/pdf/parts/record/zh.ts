// Keys of the "record" part of the pdf strings: recording while writing, and listening again.
// zh holds the key set; every key starts with `pdfRecord`.
export const zh = {
  pdfRecordTool: '录音',
  pdfRecordHint: '写下的字会一并记下时间',
  pdfRecordPause: '暂停一下',
  pdfRecordFinish: '结束',
  pdfRecordBusy: '录音笔记正在录音。请先结束那段录音再开始。',
  pdfRecordAdded: '录音已放入文档 · {time}，{size}',
  pdfRecordFailed: '没能把录音放入文档。它仍在主页的“未保存的录音”中。',
  pdfRecordListen: '听录音',
  pdfRecordList: '录音列表',
  pdfRecordMore: '{name}：更多',
  pdfRecordDeleted: '录音已删除。保存后，声音也会从文件中消失。',
} as const
