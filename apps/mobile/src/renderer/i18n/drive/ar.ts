import type { zh } from './zh'

export const ar = {
  driveTitle: 'Google Drive',
  drivePick: 'الاختيار من Google Drive',
  driveSearch: 'البحث في الملفات التي اخترتها',
  driveEmpty: 'لا توجد ملفات بعد. انقر على “الاختيار من Google Drive” لاختيار ملفات.',
  driveNoMatches: 'لا توجد ملفات مطابقة.',
  driveLoadMore: 'عرض المزيد',
  driveGoogle: 'تنسيق Google',
  driveReadOnly: 'للعرض فقط',
  driveUnsupported: 'لا يستطيع هذا التطبيق فتح هذا النوع من الملفات.',
  driveErrNotConnected: 'انقطع اتصال Google Drive. اربطه مرة أخرى من الإعدادات.',
  driveErrNotFound: 'لم يُعثر على الملف. ربما حُذف، أو لا يستطيع هذا الحساب رؤيته.',
  driveErrForbidden: 'لا يُسمح لهذا الحساب بتنزيل هذا الملف.',
  driveErrTooLarge: 'الملف كبير جدًا بحيث لا يمكن فتحه.',
  driveErrRateLimit: 'تقيّد Google الطلبات مؤقتًا. حاول مرة أخرى بعد قليل.',
  driveErrNetwork: 'تعذّر الوصول إلى Google Drive. تحقق من اتصالك بالإنترنت.',
  driveFailDenied: 'لم يتم الاتصال لأن Google لم تسمح بذلك.',
  driveFailScope:
    'لم يتم الاتصال لأن الوصول إلى Drive لم يُحدَّد. اربط الحساب مرة أخرى وحدّد عنصر Drive.',
  driveFailTraining: 'حدّد أولًا عنصر تدريب النماذج أعلاه.',
  driveConnect: 'ربط Google Drive',
  driveDisconnect: 'قطع الاتصال',
  driveExpired:
    'أنهت Google الاتصال: أُلغي الوصول أو انتهت صلاحية تسجيل الدخول. اربط الحساب مرة أخرى.',
  driveAiAccess: 'السماح للذكاء الاصطناعي بالبحث عن الملفات في Drive وقراءتها',
  driveTrainingTitle: 'قبل استخدام ملفات Drive مع الذكاء الاصطناعي',
  driveTrainingAck: 'أوقفت تدريب النماذج في حسابات الذكاء الاصطناعي التي أستخدمها مع ملفات Drive',
  driveAskChanged: 'تم تغيير “{name}” في Google Drive بعد أن فتحته.',
  driveAskReadOnly: 'لا يمكنك تعديل “{name}” في Google Drive.',
  driveAskGone: 'لم يعد “{name}” موجودًا في Google Drive، أو لا يستطيع هذا الحساب رؤيته.',
  driveOverwrite: 'استبداله في Drive',
  driveCopy: 'حفظ نسخة في Drive',
  driveCopySuffix: 'نسخة',
  driveSavedOffice:
    '“{name}” مستند Google، لذلك تُرك كما هو. حُفظت تغييراتك في Google Drive باسم “{copyName}”.',
  driveSavedCopy: 'حُفظت تغييراتك في Google Drive باسم “{copyName}”.',
  driveFreeAi:
    'لا تُعطى ملفات Drive لاتصال ذكاء اصطناعي مجاني، فقد يستخدمها للتدريب. اختر ذكاءً اصطناعيًا آخر أولًا',
  driveSolarFree:
    'ما دامت الموافقة على استخدام البيانات في Solar Free مفعّلة، لا تُرسل إليه ملفات Google Drive. أوقف الموافقة من الإعدادات ← الذكاء الاصطناعي، أو اختر ذكاءً اصطناعيًا آخر',
  driveOffHint: 'اتصل لفتح الملفات التي تختارها وحفظها',
  driveNote: 'تظهر هنا الملفات التي اخترتها في نافذة Google فقط. وعند الحفظ تعود إلى Drive.',
  driveSaveOffice: 'يُحفظ كملف Office',
  driveWaiting: 'في انتظار الرفع',
  driveKeptHere: 'محفوظ على هذا الجهاز فقط',
  driveAdded: 'الملفات المضافة إلى القائمة: {count}',
  driveErrDisk: 'تعذّر حفظ الملف على هذا الجهاز.',
  driveNoPlay: 'لا تتوفر خدمات Google Play على هذا الجهاز، لذا لا يمكن الاتصال.',
  driveDesc:
    'افتح الملفات التي تختارها من Drive وعدّلها، وعند الحفظ تعود إلى Drive. لا يرى التطبيق إلا الملفات التي تختارها.',
  driveTrainingBody:
    'لا تسمح Google بإرسال ملفات Drive إلى ذكاء اصطناعي يستخدمها لتدريب نماذجه. في خطة ChatGPT الشخصية، أوقف التدريب من الإعدادات ← عناصر التحكم في البيانات ← «تحسين النموذج للجميع». الذكاء الاصطناعي المستخدم بمفتاح API لا يتدرب افتراضيًا. ولا تُرسل ملفات Drive أبدًا إلى الذكاء الاصطناعي المجاني.',
  driveAiAccessDesc:
    'يقرأ الملفات التي اخترتها هنا فقط، ويُرسل ما يقرؤه إلى الذكاء الاصطناعي الذي تستخدمه. ولا يمكنه تعديلها أو حذفها.',
  driveConnection: 'الاتصال',
  driveDisconnectNote:
    'يقطع هذا اتصال هذا الجهاز فقط، وتبقى الأجهزة الأخرى متصلة. لإزالة وصول التطبيق بالكامل، احذفه من اتصالات الجهات الخارجية في حسابك على Google.',
  driveCopies: 'النسخ على هذا الجهاز',
  driveCopiesHint: 'تبقى المستندات التي لم تُرفع بعد',
  driveClear: 'مسح',
  driveChangedTitle: 'تغيّر الملف في Drive',
  driveAskDetail: 'تغييراتك محفوظة على هذا الجهاز. ماذا نفعل في Drive؟',
  driveKeep: 'الاحتفاظ به على هذا الجهاز فقط',
  driveUploadFailed:
    'تعذّر رفع «{name}» إلى Google Drive. تغييراتك محفوظة على هذا الجهاز وسيحاول التطبيق مرة أخرى.',
  driveHelp1:
    'افتح الإعدادات ← Google Drive واضغط [ربط Google Drive]. وأكّد أولًا البند الخاص بتدريب الذكاء الاصطناعي.',
  driveHelp2:
    'في علامة تبويب المجلدات افتح Google Drive واضغط [الاختيار من Google Drive] لتظهر نافذة Google. لا يرى التطبيق إلا الملفات التي تختارها هناك، وتبقى في القائمة للمرات القادمة.',
  driveHelp3:
    'عند الحفظ يتغير الملف في Drive أيضًا. من دون إنترنت يبقى الحفظ على هذا الجهاز ويرفعه التطبيق لاحقًا. وإذا تغيّر الملف في Drive بعد فتحه، يسأل التطبيق قبل استبداله.',
  driveHelp4:
    'تُفتح ملفات مستندات Google وجداول البيانات والعروض التقديمية كملفات Office. وعند الحفظ يبقى الأصل كما هو ويُنشأ ملف Office جديد في Drive.',
} satisfies Record<keyof typeof zh, string>
