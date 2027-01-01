import type { Lang } from '@genoffice/i18n'

/** Name of the button that lists the weights of a font (Light, Medium, Black) below it */
const LABELS: Record<Lang, string> = {
  zh: '字重',
  en: 'Weights',
  ja: '太さ',
  ko: '굵기',
  fr: 'Graisses',
  de: 'Schriftstärken',
  es: 'Grosores',
  it: 'Pesi',
  nl: 'Gewichten',
  pl: 'Grubości',
  pt: 'Pesos',
  ru: 'Начертания',
  ar: 'أوزان الخط',
  he: 'משקלים',
  hi: 'मोटाई',
  id: 'Ketebalan',
  ms: 'Ketebalan',
  th: 'น้ำหนักตัวอักษร',
  tr: 'Kalınlıklar',
  vi: 'Độ đậm',
  cs: 'Tloušťky',
  'zh-TW': '字重',
}

export const fontWeightsLabel = (lang: Lang): string => LABELS[lang]
