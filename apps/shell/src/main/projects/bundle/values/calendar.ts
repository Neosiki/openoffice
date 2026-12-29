/** Days of the calendar, as the shared values and the texts name them */

export interface CivilDate {
  year: number
  month: number
  day: number
}

const LONGEST = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** Whether there is such a day, in that year or (without one) in some year */
export function isDay(year: number | null, month: number, day: number): boolean {
  if (day < 1 || day > (LONGEST[month - 1] ?? 0)) return false
  return year === null || day < 29 || new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day
}

/** A year as written: two digits are of the years from 1970 to 2069 */
export const yearOf = (digits: string): number =>
  Number(digits) + (digits.length > 2 ? 0 : Number(digits) < 70 ? 2000 : 1900)

/** The day a `YYYY-MM-DD` value names */
export function civilDate(value: string | number): CivilDate | null {
  const match = /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(String(value))
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number]
  return isDay(year, month, day) ? { year, month, day } : null
}

/** Makes a length of time of "13일" or "30분": "13일간", "30분 간격", but not "13일 간담회" */
export const LASTING = '(?:\\s?(?:간(?:격|[의은에]|(?![가-힣]))|동안)|間)'

export const twoDigits = (value: number) => String(value).padStart(2, '0')
export const monthDayOf = (month: number, day: number) => `${twoDigits(month)}-${twoDigits(day)}`
export const isoDate = (date: CivilDate) => `${date.year}-${monthDayOf(date.month, date.day)}`

/** 0 (Sunday) to 6 */
export const weekdayOf = ({ year, month, day }: CivilDate) =>
  new Date(Date.UTC(year, month - 1, day)).getUTCDay()
