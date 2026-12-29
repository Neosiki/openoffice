import type { zh } from './zh'

export const hi = {
  pdfFlowScanned: 'यह पेज स्कैन की हुई तस्वीर है, इसमें टेक्स्ट नहीं है।',
  pdfFlowUnreadable: 'इस पेज का टेक्स्ट ठीक से पढ़ा नहीं जा सकता।',
  pdfFlowDoubtful: 'इस पेज पर टेक्स्ट का क्रम मूल से अलग हो सकता है।',
  pdfFlowEmpty: 'यह पेज खाली है।',
  pdfFlowShowPage: 'पेज को मूल रूप में देखें',
  pdfFlowPicture: 'तस्वीर',
  pdfFlowTable: 'तालिका',
  pdfFlowLetter: 'अ',
} as const satisfies Record<keyof typeof zh, string>
