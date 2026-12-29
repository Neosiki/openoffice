import type { en } from './en'

export const hi = {
  title: 'सेटिंग्स',
  general: 'सामान्य',
  folder: 'फ़ोल्डर',
  switches: 'AI क्या पढ़ता और याद रखता है',
  gone: 'यह प्रोजेक्ट अब सूची में नहीं है। इसका फ़ोल्डर होम पर “प्रोजेक्ट” में फिर से जोड़ा जा सकता है।',
  list: 'प्रोजेक्ट की सूची',

  homeOld: '{count, plural, one {# पुरानी जगह} other {# पुरानी जगहें}}',
  homeToConfirm: '{count, plural, one {# दस्तावेज़ जाँचना है} other {# दस्तावेज़ जाँचने हैं}}',
} satisfies Record<keyof typeof en, string>
