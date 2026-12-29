import type { en } from './en'

export const he = {
  title: 'העברת עבודה ל-AI',

  lineStarted:
    'התחילה הכתיבה של {count, plural, one {מסמך אחד} two {שני מסמכים} other {# מסמכים}}.',
  lineMade: 'הוכן {name}.',
  lineMadeAsHwpx: 'הוכן {name}. לא ניתן היה ליצור אותו כ-.hwp, ולכן הוא קובץ .hwpx.',
  lineAsking: 'יש {count, plural, one {שאלה אחת} two {שתי שאלות} other {# שאלות}} לגבי {name}.',
  lineStopped:
    '{count, plural, one {מסמך אחד נעצר} two {שני מסמכים נעצרו} other {# מסמכים נעצרו}}.',
  lineStoppedWhy:
    '{count, plural, one {מסמך אחד נעצר} two {שני מסמכים נעצרו} other {# מסמכים נעצרו}}. הסיבה: {why}.',
  lineAllMade:
    '{count, plural, one {המסמך החדש מוכן.} two {שני המסמכים החדשים מוכנים.} other {כל # המסמכים החדשים מוכנים.}}',
  lineAnswerFailed: 'לא ניתן היה לכתוב את התשובה המסכמת.',
  lineGone: 'הקובץ {name} לא נמצא. ייתכן שהוא נמחק, הועבר או קיבל שם אחר.',

  ruleTitle: 'להוסיף את זה להנחיות?',
  ruleAddress: 'יש כאן כתובת אינטרנט. ודאו שזה באמת מה שביקשתם.',
  ruleTake: 'הוספה',
  ruleDismiss: 'לא להוסיף',
  ruleTaken: 'נוסף',
  ruleDismissed: 'לא נוסף',

  ownTalkAi: 'בפרויקט הזה נקבע שהשיחה מתנהלת עם {name}.',
  ownWriteAi: 'בפרויקט הזה נקבע שהמסמכים נכתבים עם {name}.',

  draftOffer: 'הכנת טיוטה עם AI',
  draftOfferLead: 'לפרויקט הזה עדיין אין הנחיות. ה-AI יכול להכין טיוטה לפי המסמכים הקיימים.',
  draftTitle: 'טיוטה של ההנחיות',
  draftLead:
    'ה-AI קורא את תחילת המסמכים שתבחרו ומציע משפטים על דרך העבודה שלכם בפרויקט הזה. אחר כך תבחרו מה ייכנס להנחיות.',
  draftPicked: 'נבחרו {count} (עד {most})',
  draftMake: 'הכנת הטיוטה',
  draftAbout: 'איזו עבודה נעשית בפרויקט הזה?',
  draftAboutLead: 'אין מסמך שה-AI יכול לקרוא. תארו את העבודה, והטיוטה תתבסס על התיאור.',
  draftAboutHint: 'לדוגמה: סדנה בכל אביב, עם הודעה ודוח',
  draftRunning:
    'בקריאת {count, plural, one {מסמך אחד} two {שני מסמכים} other {# מסמכים}} ובחיפוש משפטים…',
  draftRunningAbout: 'בכתיבת משפטים לפי התיאור שלכם…',
  draftGoesOn: 'זה ימשיך גם אם תצאו מהמסך הזה.',
  draftUnread: 'לא ניתן היה לקרוא את המסמכים שנבחרו',
  draftFilesGone: 'אי אפשר לקרוא כרגע את המסמכים שנבחרו. בחרו אחרים.',
  draftNoTools: 'מודל ה-AI שנבחר לא יכול להכין טיוטה. בחרו AI אחר בהגדרות.',
  draftOtherFiles: 'בחירת מסמכים אחרים',
  rulesTitle: 'משפטים להנחיות',
  rulesLead:
    'המשפטים נמצאו {count, plural, one {במסמך אחד} two {בשני מסמכים} other {ב-# מסמכים}}. בחרו מה להוסיף, ושנו לפי הצורך.',
  rulesLeadAbout: 'המשפטים נכתבו לפי התיאור שלכם. בחרו מה להוסיף, ושנו לפי הצורך.',
  rulesNone: 'לא נמצא משפט שמתאים להנחיות.',
  ruleFromMore: '{names} ועוד {count}',
  ruleLeftOut: 'לא סומן כי יש בו כתובת אינטרנט',
  ruleHolds: 'יש בו כתובת אינטרנט',
  ruleField: 'משפט',
  ruleInvalid: 'כתבו משפט אחד של עד {most} תווים.',
  ruleOpen: 'אתם באמצע שינוי של משפט. סיימו או בטלו אותו קודם.',
  rulesFoot: 'אפשר לשנות אותם בכל עת בהגדרות, תחת ״הנחיות״.',
  rulesAdd: 'הוספת {count, plural, one {משפט אחד} two {שני משפטים} other {# משפטים}}',
  rulesAdded:
    '{count, plural, one {משפט אחד נוסף} two {שני משפטים נוספו} other {# משפטים נוספו}} להנחיות.',

  whenWriting: 'בזמן כתיבת מסמכים',
  ask: 'הצגת התוכנית לפני ההתחלה',
  askHint: 'מראה איך העבודה חולקה ומחכה ללחיצה על ״התחלה״.',
  cap: 'מסמכים במקביל',
  capHint: 'במצב אוטומטי המספר נקבע לפי הזיכרון הפנוי במחשב.',
  capAuto: 'אוטומטי',
  capUpTo: 'עד {count}',
  awake: 'לא לעבור למצב שינה בזמן הכתיבה',
  awakeHint: 'המסך עדיין יכול להיכבות.',
  notify: 'התראה בסיום או כשיש שאלה',
  notifyHint: 'רק כש-GenOffice לא בחזית.',
  settingFailed: 'לא ניתן היה לשמור את השינוי. ההגדרה חזרה למה שהייתה.',

  ais: 'ה-AI שבשימוש',
  talkAi: 'שיחה',
  talkAiHint: 'מחלק את העבודה ועונה.',
  talkAiApp: 'ה-AI שנבחר בהגדרות',
  writeAi: 'כתיבת מסמכים',
  writeAiHint: 'כותב את המסמכים שאתם מעבירים ל-AI.',
  writeAiSame: 'כמו בשיחה',
  aiCannotWrite: '{name} · לא יכול להכין מסמכים',
  writeAiNoTools: 'המודל הזה לא יכול להכין מסמכים. בחרו AI אחר.',
  aiUnusable: 'אי אפשר להשתמש ב-AI הזה כרגע. חברו אותו או בחרו אחר. הוא לעולם לא מוחלף מעצמו.',
  bothCompanies: 'תוכן המסמכים נשלח לשתי החברות: {names}.',
  alwaysAsks: 'עם {name} התוכנית מוצגת תמיד, ונכתב מסמך אחד בכל פעם.',
} satisfies Record<keyof typeof en, string>
