/**
 * A time as it is written in Korean: `오전 9:30`, `오후 2시 30분`, `14시 30분`.
 * An hour alone ("14시") is text, as is a length of time ("2시간 30분").
 */
export interface KoreanTime {
  /** The part of a day. */
  readonly value: number
  /** Shows the time the way it was written. */
  readonly pattern: string
}

const KOREAN_TIME =
  /^(?:(오전|오후)\s*)?(\d{1,2})(?::([0-5]\d)(?::([0-5]\d))?|\s*시(?:\s*([0-5]?\d)\s*분(?:\s*([0-5]?\d)\s*초)?)?)$/

export function parseKoreanTimeText(text: string): KoreanTime | null {
  const match = KOREAN_TIME.exec(text.trim())
  if (!match) return null
  const [, half, hourText, clockMinute, clockSecond, minute, second] = match
  // without a word of Korean, or with nothing but an hour, it is for others to read
  if (!half && minute === undefined) return null
  let hour = Number(hourText)
  if (hour > (half ? 12 : 23)) return null
  if (half) hour = (hour % 12) + (half === '오후' ? 12 : 0)
  const minutes = Number(clockMinute ?? minute ?? 0)
  const seconds = clockSecond ?? second
  const clock =
    clockMinute !== undefined
      ? `h:mm${seconds === undefined ? '' : ':ss'}`
      : `h"시"${minute === undefined ? '' : ' mm"분"'}${seconds === undefined ? '' : ' ss"초"'}`
  return {
    value: (hour * 3600 + minutes * 60 + Number(seconds ?? 0)) / 86_400,
    // the 412 is Korean: AM/PM reads 오전/오후 on every computer
    pattern: half ? `[$-412]AM/PM ${clock}` : clock,
  }
}
