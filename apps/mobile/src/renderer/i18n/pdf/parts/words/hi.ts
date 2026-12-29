import type { zh } from './zh'

export const hi = {
  pdfWordsTurn: 'टेक्स्ट में बदलें',
  pdfWordsToText: 'टेक्स्ट में',
  pdfWordsCorrect: 'गलत अक्षर यहाँ सुधारे जा सकते हैं।',
  pdfWordsNothing: 'लिखावट पढ़ी नहीं जा सकी। आप खुद लिख सकते हैं।',
  pdfWordsBox: 'टेक्स्ट बॉक्स में बदलें',
  pdfWordsCopy: 'सिर्फ़ टेक्स्ट कॉपी करें',
  pdfWordsCopied: 'टेक्स्ट कॉपी हो गया',
  pdfWordsCopyFailed: 'टेक्स्ट कॉपी नहीं हो सका',
  pdfWordsReading: 'लिखावट पढ़ी जा रही है',
  pdfWordsReadFailed: 'लिखावट पढ़ी नहीं जा सकी। फिर कोशिश करें।',
  pdfWordsTitle: 'लिखावट की पहचान',
  pdfWordsAbout:
    'लिखावट को टेक्स्ट में बदलने या खोजने के लिए पहचान डेटा (लगभग 20MB) एक बार डाउनलोड करना होगा। उसके बाद यह इंटरनेट के बिना काम करता है।',
  pdfWordsStays: 'आपकी लिखावट सिर्फ़ इसी डिवाइस पर पढ़ी जाती है और बाहर नहीं भेजी जाती।',
  pdfWordsMlKit:
    'Android पर Google ML Kit डिवाइस की जानकारी, ऐप वर्शन और त्रुटि कोड जैसे उपयोग के आँकड़े Google को भेजता है।',
  pdfWordsWifi: 'सिर्फ़ Wi‑Fi पर डाउनलोड करें',
  pdfWordsGet: 'डाउनलोड करें',
  pdfWordsGetting: 'पहचान डेटा डाउनलोड हो रहा है',
  pdfWordsGettingOn: 'इसे बंद करने पर भी डाउनलोड जारी रहेगा।',
  pdfWordsReady: 'लिखावट पहचान डेटा डाउनलोड हो गया',
  pdfWordsOffline: 'इंटरनेट कनेक्शन नहीं है। कनेक्ट करके फिर डाउनलोड करें।',
  pdfWordsNoWifi: 'Wi‑Fi नहीं है। Wi‑Fi से जुड़ें या ऊपर का स्विच बंद करें और फिर डाउनलोड करें।',
  pdfWordsNoSpace: 'जगह कम है। कुछ जगह खाली करके फिर डाउनलोड करें।',
  pdfWordsNotHere: 'यह डिवाइस लिखावट नहीं पढ़ सकता।',
  pdfWordsFailed: 'पहचान डेटा डाउनलोड नहीं हो सका। थोड़ी देर बाद फिर कोशिश करें।',
  pdfWordsFind: 'लिखावट में भी खोजें',
  pdfWordsFindClose: 'लिखावट में खोजने का सुझाव बंद करें',
  pdfWordsHit: 'लिखावट',
} as const satisfies Record<keyof typeof zh, string>
