// Keys of the "words" part of the pdf strings: handwriting to text, and finding it.
// zh holds the key set; every key starts with `pdfWords`.
export const zh = {
  pdfWordsTurn: '转换为文字',
  pdfWordsToText: '转文字',
  pdfWordsCorrect: '识别错的字可以在这里改正。',
  pdfWordsNothing: '没能识别出文字，可以直接输入。',
  pdfWordsBox: '转换为文本框',
  pdfWordsCopy: '只复制文字',
  pdfWordsCopied: '已复制文字',
  pdfWordsCopyFailed: '无法复制文字',
  pdfWordsReading: '正在识别手写内容',
  pdfWordsReadFailed: '无法识别手写内容。请重试。',
  pdfWordsTitle: '手写识别',
  pdfWordsAbout:
    '要把手写内容转换为文字或进行查找，需要下载一次识别数据（约 20MB）。下载后无需联网即可使用。',
  pdfWordsStays: '您写的内容只在本设备上识别，不会发送到外部。',
  pdfWordsMlKit:
    '在 Android 上，Google ML Kit 会将设备信息、应用版本、错误代码等使用指标发送给 Google。',
  pdfWordsWifi: '仅通过 Wi‑Fi 下载',
  pdfWordsGet: '下载',
  pdfWordsGetting: '正在下载识别数据',
  pdfWordsGettingOn: '关闭此窗口后仍会继续下载。',
  pdfWordsReady: '手写识别数据已下载',
  pdfWordsOffline: '未连接互联网。请连接后重新下载。',
  pdfWordsNoWifi: '未连接 Wi‑Fi。请连接 Wi‑Fi，或关闭上面的开关后重新下载。',
  pdfWordsNoSpace: '存储空间不足。请腾出空间后重新下载。',
  pdfWordsNotHere: '本设备无法识别手写内容。',
  pdfWordsFailed: '无法下载识别数据。请稍后重试。',
  pdfWordsFind: '同时查找手写内容',
  pdfWordsFindClose: '不再建议查找手写内容',
  pdfWordsHit: '手写',
} as const
