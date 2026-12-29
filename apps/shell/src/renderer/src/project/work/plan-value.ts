import type { Lang } from '@genoffice/i18n'
import type { SharedKind, SharedRow } from '@genoffice/project-store/bundle-api'
import type { WorkValue } from '@genoffice/project-store/work-api'
import { currencyOf, fieldValue, formatValue } from '../format-value'

/** Arabic-Indic and Persian digits, which `Intl` writes in some languages */
const plainDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const isDay = (iso: string): boolean => {
  const at = Date.parse(iso)
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(iso)
}

function candidates(kind: SharedKind, words: string): (string | number)[] {
  const numbers = [...plainDigits(words).matchAll(/\d+/g)].map(([digits]) => Number(digits))
  if (kind === 'amount') return [Number(plainDigits(words).replace(/\D/g, ''))]
  if (kind === 'time') {
    return numbers.flatMap((hour) =>
      [hour % 12, (hour % 12) + 12, hour].flatMap((each) =>
        [0, ...numbers].map((minute) => `${twoDigits(each)}:${twoDigits(minute)}`),
      ),
    )
  }
  // the month may be a word, and the year one of the Buddhist era
  const years = numbers.filter((each) => each > 999).flatMap((year) => [year, year - 543])
  return years
    .flatMap((year) =>
      Array.from({ length: 12 }, (_, month) =>
        numbers.map((day) => `${year}-${twoDigits(month + 1)}-${twoDigits(day)}`),
      ).flat(),
    )
    .filter(isDay)
}

/** The value these words say; undefined unless it reads back as exactly the same words */
function valueOf(
  kind: SharedKind,
  words: string,
  currency: string,
  lang: Lang,
): string | number | undefined {
  const plain = (text: string): string => text.replace(/\s/g, ' ')
  return candidates(kind, words).find(
    (value) => plain(formatValue(kind, { value, currency }, lang)) === plain(words),
  )
}

/**
 * What the field of a value starts with. A plan has its values in words only, so a
 * proposed date is read back from them; the field starts empty when that fails.
 */
export function rawOf(value: WorkValue, row: SharedRow | undefined, lang: Lang): string {
  if (value.to === undefined && row) return fieldValue(row.kind, row)
  const words = value.to ?? value.now ?? ''
  if (value.kind === 'text') return words
  const read = valueOf(value.kind, words, currencyOf(value), lang)
  return read === undefined ? '' : fieldValue(value.kind, { value: read })
}
