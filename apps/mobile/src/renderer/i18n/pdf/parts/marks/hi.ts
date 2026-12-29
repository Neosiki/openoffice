import type { zh } from './zh'

export const hi = {
  pdfMarksTitle: 'विषय-सूची और बुकमार्क',
  pdfMarksPages: 'पेज',
  pdfMarksContents: 'विषय-सूची',
  pdfMarksBookmarks: 'बुकमार्क',
  pdfMarksToggle: 'इस पेज पर बुकमार्क',
  pdfMarksAdd: 'यहाँ बुकमार्क जोड़ें',
  pdfMarksNone: 'अभी कोई बुकमार्क नहीं',
  pdfMarksReading: 'बुकमार्क पढ़े जा रहे हैं…',
  pdfMarksReadFailed: 'इस फ़ाइल के बुकमार्क नहीं पढ़े जा सके',
  pdfMarksName: 'नाम',
  pdfMarksMore: '{title} के और विकल्प',
  pdfMarksEdit: 'विषय-सूची संपादित करें',
  pdfMarksAddHere: 'इस पेज को विषय-सूची में जोड़ें',
  pdfMarksPointHere: 'इस पेज की ओर इंगित करें',
  pdfMarksDeeper: 'एक स्तर अंदर',
  pdfMarksHigher: 'एक स्तर बाहर',
  pdfMarksInsertBelow: 'नीचे डालें',
  pdfMarksMove: '{title} को ले जाएँ',
  pdfMarksFixed:
    'यह विषय-सूची संपादित नहीं की जा सकती: कुछ प्रविष्टियाँ वेब पता खोलती हैं या कोई और काम करती हैं',
} as const satisfies Record<keyof typeof zh, string>
