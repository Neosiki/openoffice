import type { zh } from './zh'

export const hi = {
  scanBookTabSource: 'किताब',
  scanBookKindLabel: 'प्रोसेसिंग प्रकार',
  scanBookKindDocument: 'दस्तावेज़',
  scanBookKindBook: 'किताब',
  scanBookLayoutLabel: 'पेज लेआउट',
  scanBookLayoutSingle: 'एक पेज',
  scanBookLayoutSpread: 'दो पेज',
  scanBookOrderLabel: 'पेज क्रम',
  scanBookOrderLeftFirst: 'बायाँ पहले',
  scanBookOrderRightFirst: 'दायाँ पहले',
  scanBookFingerTitle: 'उँगली हटाएँ',
  scanBookFingerHint: 'पेज के किनारों को दबाती उँगलियों को हटाता है।',
  scanBookSplitHandleTop: 'विभाजन रेखा का ऊपरी हैंडल',
  scanBookSplitHandleCenter: 'विभाजन रेखा का मध्य हैंडल',
  scanBookSplitHandleBottom: 'विभाजन रेखा का निचला हैंडल',
  scanBookErrPermissionDenied: 'कैमरा अनुमति आवश्यक है। कृपया डिवाइस सेटिंग में कैमरा अनुमति दें।',
  scanBookScope: 'इस तस्वीर से बने पृष्ठ {a} और {b} दोनों पर लागू होता है।',
  scanBookApply: 'लागू करें',
  scanSplitCenter: 'रेखा बीच में',
} as const satisfies Record<keyof typeof zh, string>
