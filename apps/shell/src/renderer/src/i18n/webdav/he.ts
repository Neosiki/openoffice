import type { zh } from './zh'

export const he = {
  webdavNav: 'WebDAV',
  webdavDesc:
    'חבר שרת WebDAV (כמו Nextcloud או Synology NAS) כדי לפתוח כאן את הקבצים שלו. בעת שמירה השינויים חוזרים לשרת.',
  webdavNoServers: 'עדיין לא חוברו שרתים.',
  webdavAdd: 'הוספת שרת',
  webdavFieldName: 'שם',
  webdavFieldUrl: 'כתובת השרת',
  webdavFieldUser: 'שם משתמש',
  webdavFieldPassword: 'סיסמה או סיסמת אפליקציה',
  webdavUserHint: 'השאר את שם המשתמש ריק אם השרת אינו דורש התחברות.',
  webdavInsecureWarn: 'זהו חיבור HTTP לא מוצפן. הסיסמה והקבצים עוברים ברשת בצורה קריאה.',
  webdavInsecureConfirm: 'אני מבין את הסיכון ורוצה להשתמש ב-HTTP',
  webdavSave: 'התחבר',
  webdavCancel: 'ביטול',
  webdavChecking: 'בודק את החיבור…',
  webdavRemove: 'הסרת השרת',
  webdavRemoveConfirm: 'להסיר ממחשב זה את החיבור לשרת? הקבצים בשרת לא יימחקו.',
  webdavRemoveYes: 'הסר',
  webdavRemoveKept:
    '{count} עותקי קבצים יישארו במחשב זה (שינויים שעדיין לא הועלו, או קבצים שעדיין פתוחים), בתיקייה: {folder}. הם לא יישלחו עוד לשום מקום.',
  webdavNeedPassword: 'מחשב זה לא הצליח לשמור את הסיסמה מוצפנת. הזן אותה שוב.',
  webdavPasswordRefused: 'השרת דחה את הסיסמה השמורה. הזן את הסיסמה החדשה.',
  webdavNotPersisted:
    'מחשב זה לא יכול לשמור את הסיסמה מוצפנת, ולכן תצטרך להזין אותה שוב אחרי סגירת האפליקציה.',
  webdavPrivacy:
    'הסיסמה נשארת במחשב זה בלבד, מוצפנת על ידי המערכת. קבצים עוברים רק בין מחשב זה לשרת שהזנת, בעת פתיחה או שמירה שלהם.',
  webdavEmptyTitle: 'אין שרת WebDAV מחובר',
  webdavEmptyBody: 'הוסף שרת בהגדרות ← אינטגרציות, ואז עיין בקבצים שלו ופתח אותם כאן.',
  webdavOpenSettings: 'פתיחת ההגדרות',
  webdavRoot: 'שורש',
  webdavFolderEmpty: 'התיקייה הזו ריקה.',
  webdavLoading: 'טוען…',
  webdavRefresh: 'רענון',
  webdavUnsupported: 'האפליקציה לא יכולה לפתוח פורמט זה',
  webdavOpening: 'פותח…',
  webdavServer: 'שרת',
  webdavErrUrl: 'הכתובת אינה תקינה. הזן כתובת מלאה שמתחילה ב-https:// או ב-http://.',
  webdavErrInsecure: 'סמן את האישור לפני שימוש בחיבור HTTP לא מוצפן.',
  webdavErrAuth:
    'השרת דחה את ההתחברות. בדוק את שם המשתמש והסיסמה (שירותים רבים דורשים סיסמת אפליקציה).',
  webdavErrNotFound: 'התיקייה או הקובץ הזה אינם בשרת.',
  webdavErrForbidden: 'לחשבון הזה אין הרשאה לעשות זאת.',
  webdavErrNetwork: 'לא ניתן להגיע לשרת. בדוק את הכתובת והרשת.',
  webdavErrCertificate:
    'מחשב זה אינו סומך על האישור של השרת, ולכן לא התחבר. אם ה-NAS חתם על האישור בעצמו, השתמש באישור מהימן או רשום את האישור במחשב זה.',
  webdavCertTitle: 'מחשב זה אינו סומך על האישור של שרת זה, ולכן עדיין לא התחבר.',
  webdavCertNormal: 'זה רגיל ב-NAS שחתם על האישור בעצמו.',
  webdavCertBody:
    'השווה את טביעת האצבע שלמטה לזו שמוצגת במסך ה-NAS, וסמוך עליה רק אם הן זהות. הסיסמה שלך לא נשלחה.',
  webdavCertFingerprint: 'טביעת אצבע (SHA-256)',
  webdavCertIssuer: 'הונפק על ידי',
  webdavCertExpires: 'בתוקף עד',
  webdavCertTrust: 'סמוך על אישור זה והתחבר',
  webdavCertChanged:
    'האישור של השרת אינו זה שסמכת עליו קודם. אם לא החלפת אותו, ייתכן שמישהו מיירט את החיבור: אל תסמוך עליו.',
  webdavCertTrusted: 'מתחבר עם האישור שבדקת.',
  webdavErrCertificateOpen:
    'מחשב זה אינו סומך על האישור של השרת, ולכן לא התחבר. בדוק את האישור בהגדרות ← אינטגרציות.',
  webdavErrLimit: 'אפשר לחבר עד 10 שרתים.',
  webdavErrTooLarge: 'הקובץ גדול מדי לפתיחה.',
  webdavErrRateLimit: 'השרת ביקש לנסות שוב מאוחר יותר.',
  webdavErrLocked: 'מישהו אחר נעל את הקובץ.',
  webdavErrDisk: 'לא ניתן היה לשמור את הקובץ במחשב זה.',
} satisfies Record<keyof typeof zh, string>
