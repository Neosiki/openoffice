import type { en } from './en'

export const ar = {
  title: 'مواضع مطلوب توحيدها',
  titleCount: 'مواضع مطلوب توحيدها: {count}',
  lead: 'تغيّر المحتوى المشترك، وما زال القديم في هذه المواضع. يحتفظ كل مستند بطريقته في الكتابة.',
  reading: 'جارٍ البحث عن المواضع المطلوب توحيدها…',

  short: 'كيف يُختصر الآن بدلًا من «{short}»؟',
  shortSave: 'استخدام',

  tickDocument: 'كل المواضع المؤكدة في {name}',
  places:
    '{count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}',
  picked: '{picked} من {count}',
  openNote: 'هذا المستند مفتوح. سيمحو التوحيد سجل التراجع وما كنت تكتبه في لوحة الذكاء الاصطناعي.',
  openNoteNoAi: 'هذا المستند مفتوح. سيمحو التوحيد سجل التراجع.',
  tracked:
    'تعقّب التغييرات مفعّل في هذا المستند، أو بقيت فيه تغييرات متعقَّبة. لا يُتعقَّب ما يغيّره التطبيق، لذا لا يُحدَّد شيء حتى تحدّده بنفسك.',
  becomes: 'يصبح',
  keep: 'تركه كما هو',
  released: 'أُلغي تحديده لأنه لا يمكن تغييره مع الموضع الذي اخترته.',

  near: 'نص مشابه',
  nearLead: 'قد يكون محتوى قديمًا، لكنه مكتوب بطريقة لا يعرفها التطبيق، لذا يتركه كما هو.',
  nearMore:
    'وأيضًا {count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}',
  manual: 'للتغيير يدويًا',
  kept: 'تُرك كما هو: {count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}',
  keptAgain: 'إظهار مجددًا',
  unread: 'مستندات تعذّرت قراءتها',
  references:
    'يوجد محتوى قديم أيضًا في {count, plural, zero {# مستند مرجعي} one {مستند مرجعي واحد} two {مستندين مرجعيين} few {# مستندات مرجعية} many {# مستندًا مرجعيًا} other {# مستند مرجعي}} (لم يُغيَّر).',

  local: 'يجري البحث والتغيير على هذا الحاسوب، ولا يُستهلك شيء من حصة الذكاء الاصطناعي.',
  localNoAi: 'يجري البحث والتغيير على هذا الحاسوب.',
  willKeep:
    'المواضع المؤكدة التي ألغيت تحديدها ({count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}) ستبقى كما هي، ولن تُحسب قديمة بعد الآن.',
  later: 'لاحقًا',
  align:
    'توحيد {count, plural, zero {# موضع} one {موضع واحد} two {موضعين} few {# مواضع} many {# موضعًا} other {# موضع}}',
  aligning: 'جارٍ التوحيد…',

  busy: 'ما زالت عملية توحيد أخرى جارية. حاول مجددًا بعد قليل.',
  stale:
    'تغيّر المحتوى المشترك في هذه الأثناء، فأُعيد البحث عن المواضع. راجعها ثم اضغط الزر مرة أخرى.',
  broken: 'حدث خطأ أثناء التوحيد. في الأسفل ما تبقّى الآن.',

  done: 'تم التوحيد: {done}',
  doneSome: 'تم التوحيد: {done}، لم يتم: {failed}',
  changed:
    'تم توحيد {count, plural, zero {# موضع} one {موضع واحد} two {موضعين} few {# مواضع} many {# موضعًا} other {# موضع}}',
  notAligned: 'لم يتم التوحيد',
  changedSince: 'تغيّر المستند في هذه الأثناء، فأُعيد البحث عن مواضعه.',
  stuck:
    'تم توحيد الملف، لكن علامة التبويب المفتوحة ما زالت تعرض النص القديم. أغلقها ثم افتح المستند مجددًا.',
  left: 'ما زال قديمًا: {list}.',
  leftAt:
    '{where} ({count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}})',
  leftMore:
    'وأيضًا {count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}}',

  lookingAgain: 'جارٍ البحث عمّا تبقّى…',
  lookFailed: 'تعذّر البحث عمّا تبقّى.',
  closing:
    'تم توحيد {places, plural, zero {# موضع} one {موضع واحد} two {موضعين} few {# مواضع} many {# موضعًا} other {# موضع}} في {documents, plural, zero {# مستند} one {مستند واحد} two {مستندين} few {# مستندات} many {# مستندًا} other {# مستند}} من المستندات التي تُعدّها.',
  noneLeft: 'لم يبقَ محتوى قديم بطرق الكتابة التي يعرفها التطبيق.',
  noneLeftHere: 'لم يبقَ في هذا المستند محتوى قديم بطرق الكتابة التي يعرفها التطبيق.',
  noneLeftOf: '{names}: لم يبقَ محتوى قديم بطرق الكتابة التي يعرفها التطبيق.',
  notLooked: 'لا يشمل البحث العبارات المحسوبة مثل «قبل أسبوعين» ولا النص داخل الصور.',
  remaining: 'ما تبقّى: {list}.',
  remainingOld:
    '{count, plural, zero {# موضع قديم} one {موضع قديم واحد} two {موضعان قديمان} few {# مواضع قديمة} many {# موضعًا قديمًا} other {# موضع قديم}}',
  remainingCheck:
    '{count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}} بحاجة إلى قرار',
  remainingNear:
    '{count, plural, zero {# نص مشابه} one {نص مشابه واحد} two {نصان مشابهان} few {# نصوص مشابهة} many {# نصًا مشابهًا} other {# نص مشابه}}',
  remainingManual:
    '{count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}} للتغيير يدويًا',
  remainingKept:
    '{count, plural, zero {# موضع} one {موضع واحد} two {موضعان} few {# مواضع} many {# موضعًا} other {# موضع}} دون تغيير',
  remainingUnread:
    '{count, plural, zero {# مستند غير مقروء} one {مستند واحد غير مقروء} two {مستندان غير مقروءَين} few {# مستندات غير مقروءة} many {# مستندًا غير مقروء} other {# مستند غير مقروء}}',

  slideNumber: 'الشريحة {number}',
  whereIn: '{place}، {area}',
  areaBody: 'النص الأساسي',
  areaTable: 'جدول',
  areaHeader: 'رأس الصفحة',
  areaFooter: 'تذييل الصفحة',
  areaFootnote: 'حاشية سفلية',
  areaEndnote: 'تعليق ختامي',
  areaTextbox: 'مربع نص',
  areaComment: 'تعليق',
  areaSlide: 'شريحة',
  areaNotes: 'ملاحظات',
  areaMaster: 'الشريحة الرئيسية',
  areaChart: 'مخطط',
  areaCell: 'خلية',
  areaSheetHeader: 'رأس الصفحة أو تذييلها',
  areaSheetName: 'اسم الورقة',
  areaFormula: 'صيغة',
  areaField: 'حقل',
  areaTopic: 'موضوع',
  areaTopicNote: 'ملاحظة الموضوع',
  areaCode: 'تعليمات برمجية',
  areaFileName: 'اسم الملف',
  areaOther: 'موضع آخر',

  whyOtherYearWord: 'تسبقه كلمات مثل «العام الماضي»، فقد يكون المقصود سنة أخرى.',
  whyOtherYearNearby: 'كُتبت سنة أخرى في الفقرة نفسها.',
  whyTwoDigitYear: 'السنة من رقمين فقط، فقد لا يكون هذا تاريخًا.',
  whyNoWeekday: 'لا يوجد يوم من أيام الأسبوع بجانبه، فقد لا يكون هذا تاريخًا.',
  whyWrongWeekday: 'يوم الأسبوع المكتوب بجانبه لا يوافق هذا التاريخ.',
  whyUnknownWeekday: 'لا يمكن إعادة كتابة يوم الأسبوع بجانبه. راجعه بنفسك.',
  whyDayMonthOrder: 'ليس واضحًا أي الرقمين هو اليوم وأيهما الشهر.',
  whyNoMeridiem: 'ليس واضحًا هل المقصود صباحًا أم مساءً.',
  whyRange: 'هذا أحد طرفي نطاق قد لا يعود متسقًا.',
  whyBareNumber: 'هذا رقم بلا عملة، فقد لا يكون مبلغًا.',
  whyInexact: 'لا يمكن التعبير عن المبلغ الجديد بدقة بهذه الوحدة.',
  whyPartOfWord: 'قد يكون جزءًا من كلمة أخرى.',
  whyNoShort: 'ليس للقيمة الجديدة صيغة مختصرة، لذا يوضع النص الكامل هنا.',
  whySameAsOther: 'يطابق القيمة الحالية لما يلي: {names}.',
  whyTwoItems:
    'يُغيَّر هنا بوصفه «{name}». كانت القيمة القديمة نفسها مستخدمة في «{names}»، لذا يمكنك اختيار واحد منها فقط.',
  whyRepeatedColumn: 'يتكرر التاريخ نفسه في هذا العمود، كما في دفتر حسابات أو جدول مناوبات.',
  whyNumberCell: 'قد تستخدم خلايا أخرى هذا الرقم في حساباتها.',
  whyKeptBefore: 'سبق أن تركت هذا الموضع كما هو.',

  manualFormula: 'جزء من صيغة.',
  manualSheetName: 'هذا اسم ورقة.',
  manualAutoDate: 'هذا تاريخ يملؤه البرنامج تلقائيًا.',
  manualField: 'جزء من حقل.',
  manualChartData: 'مأخوذ من بيانات مخطط.',
  manualCode: 'موجود في تعليمات برمجية، أو في جزء لا يظهر من الصفحة.',
  manualEncoding: 'الملف غير محفوظ بترميز UTF-8.',
  manualFormat: 'لا يغيّر التطبيق الملفات بهذا التنسيق.',
  manualFileName: 'موجود في اسم الملف.',
} satisfies Record<keyof typeof en, string>
