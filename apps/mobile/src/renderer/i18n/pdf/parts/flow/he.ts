import type { zh } from './zh'

export const he = {
  pdfFlowScanned: 'העמוד הזה הוא תמונה סרוקה ללא טקסט.',
  pdfFlowUnreadable: 'לא ניתן לקרוא נכון את הטקסט בעמוד הזה.',
  pdfFlowDoubtful: 'ייתכן שסדר הטקסט בעמוד הזה שונה מהמקור.',
  pdfFlowEmpty: 'העמוד הזה ריק.',
  pdfFlowShowPage: 'הצגת העמוד המקורי',
  pdfFlowPicture: 'תמונה',
  pdfFlowTable: 'טבלה',
  pdfFlowLetter: 'א',
} as const satisfies Record<keyof typeof zh, string>
