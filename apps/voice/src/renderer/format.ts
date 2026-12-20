import { htmlLang, type Lang } from '@genoffice/i18n'
import type { TFunc } from './i18n/locale'

/** `386MB`, `1.2GB`: decimal units, as download pages and disks count. */
export function sizeText(bytes: number, lang: Lang): string {
  const [amount, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB']
  const digits = unit === 'GB' && amount < 10 ? 1 : 0
  const shown = new Intl.NumberFormat(htmlLang(lang), { maximumFractionDigits: digits })
  return `${shown.format(amount)}${unit}`
}

/** `1시간 12분`, `4분`, `35초` */
export function lengthText(ms: number, t: TFunc): string {
  const seconds = Math.round(ms / 1_000)
  if (seconds < 60) return t('seconds', { seconds })
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('minutes', { minutes })
  return t('hoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

export function languageName(code: string, lang: Lang): string {
  const locale = htmlLang(lang)
  return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
}
