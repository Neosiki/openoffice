import type { zh } from './zh'

export const he = {
  scanPaperLabel: 'גודל נייר',
  scanPaperImageSize: 'גודל התמונה',
  scanQualityLabel: 'איכות',
  scanQualityOriginal: 'מקורית',
  scanQualityBalanced: 'מאוזנת',
  scanQualityCompact: 'קטנה',
  scanRecentNamesLabel: 'שמות אחרונים',
  scanCopyAllText: 'העתק את כל הטקסט',
  scanCopiedTextToast: 'הטקסט מכל העמודים הועתק.',
  scanAskAi: 'שאל את ה-AI',
  scanDeleteAfterExportConfirm: 'הייצוא הסתיים. למחוק את האוסף הזה?',
  scanDeleteAfterExportDelete: 'מחק',
  scanDeleteAfterExportKeep: 'שמור',
  scanErrStorageFull: 'אין מספיק שטח אחסון. האוסף שלך עדיין שמור.',
  scanErrCopyFailed: 'לא ניתן להעתיק את הטקסט.',
  scanMakeFile: 'יצירת קובץ',
  scanSizeAbout: 'כ-{size}',
  scanResultKeep: 'עדיין לא נשמר. שמרו או שתפו כדי לשמור את הקובץ.',
  scanOcrModelLoading: 'המודל לזיהוי טקסט בהורדה. הישארו מחוברים לאינטרנט ונסו שוב בעוד רגע.',
} as const satisfies Record<keyof typeof zh, string>
