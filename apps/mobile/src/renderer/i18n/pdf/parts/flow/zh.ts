// Keys of the "flow" part of the pdf strings: the text without the pages.
// zh holds the key set; every key starts with `pdfFlow`.
export const zh = {
  pdfFlowScanned: '此页是扫描图片，没有文字。',
  pdfFlowUnreadable: '无法正确读取此页的文字。',
  pdfFlowDoubtful: '此页文字的顺序可能与原页不同。',
  pdfFlowEmpty: '此页为空白。',
  pdfFlowShowPage: '查看此页原样',
  pdfFlowPicture: '图片',
  pdfFlowTable: '表格',
  pdfFlowLetter: '文',
} as const
