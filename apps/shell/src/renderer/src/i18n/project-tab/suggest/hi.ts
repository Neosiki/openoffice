import type { en } from './en'

export const hi = {
  title: 'दस्तावेज़ों में दोहराए गए मान',
  titleCount: 'दस्तावेज़ों में दोहराए गए मान: {count}',
  lead: 'इन्हें साझा सामग्री में जोड़ें, फिर कोई मान बदलने पर ऐप अपडेट करने की जगहें ढूँढ देगा। ये इसी PC पर मिले हैं।',
  reading: 'दस्तावेज़ देखे जा रहे हैं…',
  none: 'कई दस्तावेज़ों में दोहराया गया कोई और मान नहीं है।',
  take: '“{name}” जोड़ें',
  name: '{value} का नाम',
  used: '{documents} दस्तावेज़, {places, plural, one {# जगह} other {# जगहें}}',
  link: '{file} में “{label}” के समान। इन्हें लिंक करें, तो वह सेल बदलने पर ऐप बताएगा।',
  dismiss: 'फिर न दिखाएँ',
  dismissed: '“{name}” फिर नहीं दिखाया जाएगा।',
  more: '{count} और दिखाएँ',
  textHint: 'स्थान जैसा टेक्स्ट आप ख़ुद जोड़ सकते हैं।',
  cancel: 'रद्द करें',
  add: '{count} मान जोड़ें',
} satisfies Record<keyof typeof en, string>
