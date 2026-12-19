import type { zh } from './zh'

export const hi = {
  untitled: 'शीर्षकहीन चित्र',
  dlgSaveTitle: 'चित्र सहेजें',
  btnSave: 'सहेजें',
  btnDontSave: 'न सहेजें',
  btnCancel: 'रद्द करें',
  closeUnsavedMsg: 'क्या इस चित्र के बदलाव सहेजने हैं?',
  closeUnsavedDetail: 'न सहेजने पर आपके बदलाव खो जाएँगे।',
  flattenMsg: 'पारदर्शी हिस्से सफ़ेद हो जाएँगे। JPEG के रूप में सहेजें?',
  flattenDetail: 'पारदर्शिता बनाए रखने के लिए PNG या WebP में सहेजें।',
  failUnreadable: 'फ़ाइल पढ़ी नहीं जा सकती।',
  failNotPicture: 'यह PNG, JPEG, WebP, GIF या BMP चित्र नहीं है।',
} satisfies Record<keyof typeof zh, string>
