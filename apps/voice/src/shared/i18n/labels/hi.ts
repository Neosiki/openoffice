import type { zh } from './zh'

export const hi = {
  speaker: 'वक्ता {n}',
  minutes: '{minutes} मिनट',
  seconds: '{seconds} सेकंड',
  items: 'निशान और मेमो',
  mark: 'निशान',
  missing: '{length} नहीं है',
  missingWhy: '{length} नहीं है ({why})',
  append: 'बाद में रिकॉर्ड',
  pause: 'रुका हुआ',
  call: 'कॉल',
  microphone: 'माइक्रोफ़ोन नहीं',
  sleep: 'कंप्यूटर स्लीप में',
  recorder: 'रिकॉर्डिंग त्रुटि',
  system: 'सिस्टम',
  memo: 'मेमो',
} satisfies Record<keyof typeof zh, string>
