// Keys of the "marks" part of the pdf strings: bookmarks and the contents.
// zh holds the key set; every key starts with `pdfMarks`.
export const zh = {
  pdfMarksTitle: '目录和书签',
  pdfMarksPages: '页面',
  pdfMarksContents: '目录',
  pdfMarksBookmarks: '书签',
  pdfMarksToggle: '为此页加书签',
  pdfMarksAdd: '为此页添加书签',
  pdfMarksNone: '还没有书签',
  pdfMarksReading: '正在读取书签…',
  pdfMarksReadFailed: '无法读取此文件的书签',
  pdfMarksName: '名称',
  pdfMarksMore: '{title} 的更多操作',
  pdfMarksEdit: '编辑目录',
  pdfMarksAddHere: '将当前页加入目录',
  pdfMarksPointHere: '指向当前页',
  pdfMarksDeeper: '降低一级',
  pdfMarksHigher: '提升一级',
  pdfMarksInsertBelow: '在下方插入',
  pdfMarksMove: '移动 {title}',
  pdfMarksFixed: '此目录无法编辑：有的条目会打开网址或执行其他操作',
} as const
