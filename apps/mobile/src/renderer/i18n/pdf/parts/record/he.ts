import type { zh } from './zh'

export const he = {
  pdfRecordTool: 'הקלטה',
  pdfRecordHint: 'לכל מה שכותבים נשמר גם הזמן',
  pdfRecordPause: 'השהיה',
  pdfRecordFinish: 'סיום',
  pdfRecordBusy: 'מתבצעת הקלטה של הערה קולית. יש לסיים אותה קודם.',
  pdfRecordAdded: 'ההקלטה נוספה למסמך · {time}, {size}',
  pdfRecordFailed:
    'לא ניתן היה להוסיף את ההקלטה למסמך. היא נמצאת במסך הבית תחת ״הקלטות שלא נשמרו״.',
  pdfRecordListen: 'האזנה להקלטה',
  pdfRecordList: 'הקלטות',
  pdfRecordMore: 'עוד עבור {name}',
  pdfRecordDeleted: 'ההקלטה נמחקה. אחרי השמירה הקול ייעלם גם מהקובץ.',
} as const satisfies Record<keyof typeof zh, string>
