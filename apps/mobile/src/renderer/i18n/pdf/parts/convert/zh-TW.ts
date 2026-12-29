import type { zh } from './zh'

export const zhTW = {
  pdfConvertMenu: '轉換為 Word、Excel 或圖片',
  pdfConvertTitle: '轉換為其他格式',
  pdfConvertFormat: '格式',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: '圖片',
  pdfConvertText: '文字',
  pdfConvertPages: '頁面',
  pdfConvertAllPages: '全部',
  pdfConvertThisPage: '目前頁面',
  pdfConvertSomePages: '選擇',
  pdfConvertNote:
    '在此裝置上轉換，不會傳送到外部。原始檔案保持不變，另外建立新檔案。複雜頁面的樣式可能有所不同。',
  pdfConvertMarks:
    '手寫、螢光標示、文字方塊、加入的圖片等不會出現在轉為文字的頁面中。要一併保留，請轉換為圖片。',
  pdfConvertTape: '用膠帶遮住的文字在新檔案中會直接顯示出來。',
  pdfConvertMemos: '註解的內容不會包含在新檔案中。',
  pdfConvertMakeWord: '建立 Word 檔案',
  pdfConvertMakeExcel: '建立 Excel 檔案',
  pdfConvertMakePicture: '建立圖片檔案',
  pdfConvertMakeText: '建立文字檔案',
  pdfConvertNoText: '這些頁面是掃描件，沒有文字。請先辨識文字，再進行轉換。',
  pdfConvertDenied: '此文件不允許複製內容，因此無法轉換為其他格式。',
  pdfConvertAsPictures: '以下頁面無法轉為文字，已以圖片放入：{pages}',
  pdfConvertLeftOut: '以下頁面未能轉換：{pages}',
  pdfConvertNoPassword: '新檔案沒有密碼保護。',
} as const satisfies Record<keyof typeof zh, string>
