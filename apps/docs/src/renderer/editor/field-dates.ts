import { formatFieldDate } from '../ai/field-ops'

/** the names a picture asks for, in the words of `locale` instead of English */
function named(now: Date, picture: string, locale: string): string {
  const word = (options: Intl.DateTimeFormatOptions, type: Intl.DateTimeFormatPartTypes): string =>
    new Intl.DateTimeFormat(locale, options).formatToParts(now).find((p) => p.type === type)
      ?.value ?? ''
  return picture.replace(/'[^']*'|MMMM|MMM|dddd|ddd|am\/pm|AM\/PM/g, (token) => {
    switch (token) {
      case 'MMMM':
        return `'${word({ month: 'long', day: 'numeric' }, 'month')}'`
      case 'MMM':
        return `'${word({ month: 'short', day: 'numeric' }, 'month')}'`
      case 'dddd':
        return `'${word({ weekday: 'long' }, 'weekday')}'`
      case 'ddd':
        return `'${word({ weekday: 'short' }, 'weekday')}'`
      case 'am/pm':
      case 'AM/PM': {
        const half = word({ hour: 'numeric', hour12: true }, 'dayPeriod')
        return half ? `'${half}'` : token
      }
      default:
        return token
    }
  })
}

/**
 * What a DATE or TIME field shows at `now`: its own picture (`\@ "yyyy-MM-dd"`)
 * when it has one, else the short form of `locale`.
 */
export function fieldDateText(instr: string, now: Date, locale: string): string {
  const picture = /\\@\s*(?:"([^"]*)"|(\S+))/.exec(instr)
  const form = picture?.[1] ?? picture?.[2]
  if (form) return formatFieldDate(now, named(now, form, locale))
  return /^\s*TIME\b/i.test(instr)
    ? now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : now.toLocaleDateString(locale)
}
