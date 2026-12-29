import type { zh } from './zh'

export const hi = {
  pdfAloudMenu: 'पढ़कर सुनाएँ',
  pdfAloudPrevious: 'पिछला वाक्य',
  pdfAloudNext: 'अगला वाक्य',
  pdfAloudPlay: 'पढ़ें',
  pdfAloudPause: 'रोकें',
  pdfAloudVoice: 'आवाज़',
  pdfAloudVoiceNumber: '{language} आवाज़ {n}',
  pdfAloudClose: 'पढ़ना बंद करें',
  pdfAloudNoText: 'पढ़ने के लिए कोई टेक्स्ट नहीं है।',
  pdfAloudNoVoice:
    'पढ़ने के लिए {language} की आवाज़ नहीं है। फ़ोन की सेटिंग में टेक्स्ट-टू-स्पीच से इसे डाउनलोड करें।',
  pdfAloudNoEngine: 'इस फ़ोन में टेक्स्ट-टू-स्पीच की सुविधा नहीं है। फ़ोन की सेटिंग देखें।',
  pdfAloudRecording: 'रिकॉर्डिंग के दौरान पढ़कर नहीं सुनाया जा सकता।',
  pdfAloudFailed: 'पढ़कर नहीं सुनाया जा सका। फिर से कोशिश करें।',
} as const satisfies Record<keyof typeof zh, string>
