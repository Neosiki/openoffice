import type { zh } from './zh'

export const hi = {
  pdfRecordTool: 'रिकॉर्ड करें',
  pdfRecordHint: 'आप जो लिखते हैं, उसका समय भी साथ रहता है',
  pdfRecordPause: 'थोड़ा रोकें',
  pdfRecordFinish: 'समाप्त करें',
  pdfRecordBusy: 'एक वॉइस नोट रिकॉर्ड हो रहा है। पहले उसे समाप्त करें।',
  pdfRecordAdded: 'रिकॉर्डिंग दस्तावेज़ में जोड़ दी गई · {time}, {size}',
  pdfRecordFailed:
    'रिकॉर्डिंग दस्तावेज़ में नहीं जुड़ सकी। वह होम पर “बिना सहेजी रिकॉर्डिंग” में है।',
  pdfRecordListen: 'रिकॉर्डिंग सुनें',
  pdfRecordList: 'रिकॉर्डिंग की सूची',
  pdfRecordMore: '{name} के लिए और विकल्प',
  pdfRecordDeleted: 'रिकॉर्डिंग हटा दी गई। सहेजने पर फ़ाइल से भी आवाज़ हट जाएगी।',
} as const satisfies Record<keyof typeof zh, string>
