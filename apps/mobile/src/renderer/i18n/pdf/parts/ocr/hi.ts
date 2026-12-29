import type { zh } from './zh'

export const hi = {
  pdfOcrOffer: 'कुछ पेज स्कैन किए हुए हैं',
  pdfOcrStart: 'टेक्स्ट पहचानें',
  pdfOcrPreparing: 'पढ़ने लायक पेज खोजे जा रहे हैं…',
  pdfOcrReading: 'टेक्स्ट पढ़ा जा रहा है… (पेज {page}/{total})',
  pdfOcrStop: 'रोकें',
  pdfOcrStopped: '{total} में से {done} पेज पढ़कर रोक दिया गया',
  pdfOcrResume: 'आगे पढ़ें',
  pdfOcrRetry: 'फिर से कोशिश करें',
  pdfOcrProtected:
    'पासवर्ड वाले दस्तावेज़ में स्कैन किए पेजों का टेक्स्ट नहीं पहचाना जाता। PDF टूल के “{tool}” से अनलॉक की गई कॉपी में यह हो सकता है।',
  pdfOcrClose: 'सूचना बंद करें',
  pdfOcrMenu: 'स्कैन किए पेजों का टेक्स्ट पहचानें',
  pdfOcrDone: 'सारा टेक्स्ट पढ़ लिया गया। अब आप उसे खोज और कॉपी कर सकते हैं।',
  pdfOcrDoneFailed: 'टेक्स्ट पढ़ लिया गया, लेकिन कुछ पेज नहीं पढ़े जा सके: {pages}',
  pdfOcrNoText: 'स्कैन किए पेजों पर कोई टेक्स्ट नहीं मिला।',
  pdfOcrAllText: 'पहचानने के लिए कोई पेज बाकी नहीं है।',
  pdfOcrNotSaved: 'दस्तावेज़ सेव हो गया, लेकिन पहचाना गया टेक्स्ट फ़ाइल में नहीं जोड़ा जा सका।',
  pdfOcrGettingModel: 'टेक्स्ट पहचान मॉडल तैयार किया जा रहा है (सिर्फ़ पहली बार)…',
} as const satisfies Record<keyof typeof zh, string>
