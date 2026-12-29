/** Times of the day as documents write them, each able to write another time the same way */
import { LASTING, twoDigits } from './calendar'
import type { Rewritten } from './date'
import { dayHalves, escaped } from './names'
import { inDigitsOf, keepLongest, piecesOf, plainTwin, type Span } from './scan'
import type { CheckReason } from './types'

export interface TimeFind extends Span {
  /** Since midnight */
  minutes: number
  /** `no-meridiem`: nothing says which half of the day it is in */
  doubt?: CheckReason
  write(to: number): Rewritten
}

/** The hours each word of the day is said for; at other hours it gives way to 오전 or 오후 */
const PARTS_OF_DAY: Record<string, readonly [from: number, to: number]> = {
  새벽: [0, 5],
  아침: [6, 9],
  낮: [11, 15],
  저녁: [17, 20],
  밤: [20, 23],
}

const LETTERS = '[AaPp]\\.?\\s?[Mm]\\b\\.?'
/** "2시간", "2시대", "14시리즈" are no times */
const NO_HOUR = '(?![간대각점군리절間])'
/** "반" for half past, not the first syllable of another word */
const HALF_PAST = '[반半](?![가-힣])|반(?=에|부터|까지|쯤|경|으로|은|이|을)'

function patterns() {
  const others = [...dayHalves().keys()].map(escaped).join('|')
  const latin = `(?<![\\p{L}\\p{N}])(?:${LETTERS}|${others})`
  const before = `(오전|오후|${Object.keys(PARTS_OF_DAY).join('|')}|${latin})(\\s{0,3})`
  const after = `(\\s{0,3})(${LETTERS}|${others})(?![\\p{L}\\p{M}])`
  return {
    /** word, gap, hour, unit, gap, minutes, unit, half past */
    unit: new RegExp(
      `(?:${before})?(?<![\\d.:])(\\d{1,2})(\\s{0,3}[시時时点點])${NO_HOUR}` +
        `(?:(\\s{0,3})(\\d{1,2})(\\s{0,3}[분分])(?!${LASTING})|(\\s{0,3}(?:${HALF_PAST})))?`,
      'gu',
    ),
    /** word, gap, hour, colon, minutes, gap, word */
    clock: new RegExp(
      `(?:${before})?(?<![\\d:.]|\\d\\s:\\s?)(\\d{1,2})(\\s{0,2}:\\s{0,2})([0-5]\\d)` +
        `(?!\\d|\\s?:\\s?\\d|\\.\\d)(?:${after})?`,
      'gu',
    ),
    /** hour, gap, word */
    hour: new RegExp(`(?<![\\d:.,/-])(\\d{1,2})${after}`, 'gu'),
  }
}
let compiled: ReturnType<typeof patterns> | undefined

const isLetters = (word: string) => /^[ap]/i.test(word) && /m\.?$/i.test(word)
/** Midnight is hour 0 in Korean, Japanese and Chinese, and 12 beside the words of other languages */
const saysZero = (word: string) => !word || /[\p{sc=Hang}\p{sc=Hani}]/u.test(word)

/** The hour of the day `hour` means beside `word`; out of range when it means none */
function hourOf(word: string, hour: number): number {
  if (hour > 12 || !word) return hour
  const twelfth = hour % 12
  if (word === '낮') return twelfth < 7 ? twelfth + 12 : hour
  if (word === '밤') return twelfth < 6 ? twelfth : twelfth + 12
  if (word === '저녁') return hour === 12 ? 0 : hour + 12
  if (word === '아침') return hour
  const afternoon = isLetters(word)
    ? /^p/i.test(word)
    : word === '오후' || (dayHalves().get(word)?.afternoon ?? false)
  return afternoon ? twelfth + 12 : twelfth
}

/** The word for another hour: the same one, or the one for its half of the day */
function wordAt(word: string, hour: number): string {
  const part = PARTS_OF_DAY[word]
  if (part && hour >= part[0] && hour <= part[1]) return word
  if (part || word === '오전' || word === '오후') return hour < 12 ? '오전' : '오후'
  if (!isLetters(word)) return dayHalves().get(word)!.pair[hour < 12 ? 0 : 1]
  const letter = hour < 12 ? 'a' : 'p'
  return (/^[A-Z]/.test(word) ? letter.toUpperCase() : letter) + word.slice(1)
}

/** Every time in a text. Two finds of the same characters are the two halves of the day */
export function readTimes(text: string): TimeFind[] {
  const twin = plainTwin(text)
  if (!/\d/.test(twin)) return []
  const re = (compiled ??= patterns())
  const finds: TimeFind[] = []
  /** Whether hours below ten carry a zero in this text, by the first that shows it */
  const zeros = new Map<string, boolean>()

  const add = (
    match: RegExpExecArray,
    at: { word: number; hour: number },
    minute: number,
    write: (pieces: string[], hour: string, minute: number, word: string) => string,
  ) => {
    const word = at.word >= 0 ? (match[at.word + 1] ?? '') : ''
    const written = match[at.hour + 1]!
    const shown = Number(written)
    const style = word ? 'word' : match[0].includes(':') ? 'clock' : 'unit'
    if (shown < 10 && !zeros.has(style)) zeros.set(style, written.length === 2)
    const hour = hourOf(word, shown)
    if (hour > 23 || minute > 59) return
    /** On a clock only "1:30" can be another half of the day (or a ratio), not "10:30" */
    const ambiguous =
      !word &&
      (style === 'clock'
        ? written.length === 1
        : shown > 0 && shown <= 12 && !written.startsWith('0'))
    const hours = ambiguous && shown > 0 ? [hour % 12, (hour % 12) + 12] : [hour]
    for (const read of hours)
      finds.push({
        start: match.index,
        end: match.index + match[0].length,
        minutes: read * 60 + minute,
        doubt: ambiguous ? 'no-meridiem' : undefined,
        write: (to) => {
          const next = Math.floor(to / 60)
          // "2시" for two in the afternoon goes on in the twelve-hour clock, "9시" at nine does not
          const twelve = word ? shown < 13 : read > shown
          const number = twelve && (next > 0 || !saysZero(word)) ? next % 12 || 12 : next
          const zero =
            shown < 10
              ? written.length === 2
              : (zeros.get(style) ?? (style === 'clock' && !ambiguous))
          const pieces = piecesOf(text, match)
          const digits = zero ? twoDigits(number) : String(number)
          return {
            text: write(
              pieces,
              number === shown ? pieces[at.hour]! : inDigitsOf(pieces[at.hour]!, digits),
              to % 60,
              word &&
                (Math.floor(read / 12) === Math.floor(next / 12) && !PARTS_OF_DAY[word]
                  ? pieces[at.word]!
                  : wordAt(word, next)),
            ),
          }
        },
      })
  }

  for (const match of twin.matchAll(re.unit)) {
    const minute = match[8] ? 30 : Number(match[6] ?? 0)
    add(match, { word: 0, hour: 2 }, minute, (pieces, hour, to, word) => {
      const [, gap, , unit, minuteGap, minutes, minuteUnit, half] = pieces as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ]
      const korean = unit.endsWith('시')
      const head = word + gap + hour + unit
      if (to === 30 && half) return head + half
      if (to === 0 && !(minutes && Number(plainTwin(minutes)) === 0)) return head
      const plain = to < 10 && /^\D*0/.test(plainTwin(minutes)) ? twoDigits(to) : String(to)
      const digits = inDigitsOf(hour + minutes, minutes && to === 0 ? '00' : plain)
      // written tight ("오후2시") the minutes follow tight, else after a blank
      const tight = !korean || (word !== '' && gap === '')
      const between = minutes ? minuteGap : half ? half.slice(0, -1) || ' ' : tight ? '' : ' '
      return head + between + digits + (minuteUnit || (korean ? '분' : '分'))
    })
  }
  for (const match of twin.matchAll(re.clock)) {
    const before = Boolean(match[1])
    add(match, { word: before ? 0 : 6, hour: 2 }, Number(match[5]), (pieces, hour, to, word) => {
      const [, gap, , colon, minutes, afterGap] = pieces as [
        string,
        string,
        string,
        string,
        string,
        string,
      ]
      const clock = hour + colon + inDigitsOf(minutes, twoDigits(to))
      return before ? word + gap + clock : clock + afterGap + word
    })
  }
  for (const match of twin.matchAll(re.hour)) {
    add(match, { word: 2, hour: 0 }, 0, (pieces, hour, to, word) => {
      const minutes = to ? `:${twoDigits(to)}` : ''
      return hour + inDigitsOf(hour, minutes) + pieces[1]! + word
    })
  }
  return keepLongest(finds)
}
