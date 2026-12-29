import type { zh } from './zh'

export const hi = {
  pdfConvertMenu: 'Word, Excel या तस्वीरों में बदलें',
  pdfConvertTitle: 'दूसरे फ़ॉर्मैट में बदलें',
  pdfConvertFormat: 'फ़ॉर्मैट',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'तस्वीर',
  pdfConvertText: 'टेक्स्ट',
  pdfConvertPages: 'पेज',
  pdfConvertAllPages: 'सभी',
  pdfConvertThisPage: 'यह पेज',
  pdfConvertSomePages: 'चुनें',
  pdfConvertNote:
    'फ़ाइल इसी डिवाइस पर बदली जाती है और कहीं भेजी नहीं जाती। मूल फ़ाइल वैसी ही रहती है और नई फ़ाइल बनती है। जटिल पेज अलग दिख सकते हैं।',
  pdfConvertMarks:
    'लिखावट, हाइलाइट, टेक्स्ट बॉक्स, जोड़े गए चित्र आदि टेक्स्ट के रूप में लाए गए पेजों में नहीं आते। इन्हें साथ रखने के लिए तस्वीरों में बदलें।',
  pdfConvertTape: 'टेप से ढका टेक्स्ट नई फ़ाइल में पढ़ा जा सकता है।',
  pdfConvertMemos: 'मेमो में लिखी बातें नई फ़ाइल में नहीं आतीं।',
  pdfConvertMakeWord: 'Word फ़ाइल बनाएँ',
  pdfConvertMakeExcel: 'Excel फ़ाइल बनाएँ',
  pdfConvertMakePicture: 'तस्वीर फ़ाइल बनाएँ',
  pdfConvertMakeText: 'टेक्स्ट फ़ाइल बनाएँ',
  pdfConvertNoText:
    'ये स्कैन किए हुए पेज हैं और इनमें टेक्स्ट नहीं है। पहले टेक्स्ट पहचानें, फिर बदलें।',
  pdfConvertDenied:
    'इस दस्तावेज़ की सामग्री कॉपी करने की अनुमति नहीं है, इसलिए इसे बदला नहीं जा सकता।',
  pdfConvertAsPictures:
    'जिन पेजों का टेक्स्ट नहीं लाया जा सका, वे तस्वीर के रूप में डाले गए: {pages}',
  pdfConvertLeftOut: 'जो पेज बदले नहीं जा सके: {pages}',
  pdfConvertNoPassword: 'नई फ़ाइल पर कोई पासवर्ड नहीं है।',
} as const satisfies Record<keyof typeof zh, string>
