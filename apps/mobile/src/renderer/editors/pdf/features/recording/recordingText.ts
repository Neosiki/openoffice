import { htmlLang, type Lang } from '@genoffice/i18n'

/** `640KB`, `2.1MB`, `48MB`: decimal units, and a tenth while it says something. */
export function recordedSize(bytes: number, lang: Lang): string {
  const [amount, unit] = bytes >= 1e6 ? [bytes / 1e6, 'MB'] : [Math.ceil(bytes / 1e3), 'KB']
  const shown = new Intl.NumberFormat(htmlLang(lang), {
    maximumFractionDigits: unit === 'MB' && amount < 10 ? 1 : 0,
  })
  return `${shown.format(amount)}${unit}`
}
