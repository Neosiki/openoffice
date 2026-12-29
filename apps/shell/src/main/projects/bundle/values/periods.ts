/** Periods and ranges: whether a date, a time or an amount still fits what it is joined to */
import { isoDate, LASTING, type CivilDate } from './calendar'
import { doubt, type Candidate, type Moment } from './candidate'
import type { DateFind } from './date'
import { matchAt, type Span } from './scan'
import type { TimeFind } from './time'

/** One spot of the text that holds a date or a time, with every way to read it */
type Spot = Span &
  ({ kind: 'date'; finds: readonly DateFind[] } | { kind: 'time'; finds: readonly TimeFind[] })

/** What stands at the other end of a period */
interface OtherEnd {
  side: 'before' | 'after'
  /** Null when it is something that is no date or time */
  spot: Spot | null
}

// ---------------------------------------------------------------------------
// The signs that join two ends

const TILDE = '\\s{0,3}[~∼〜]\\s{0,3}'
const DASH = '\\s{0,3}[-–—―\\u2212]\\s{0,3}'
const FROM = '\\s{0,2}부터\\s{0,3}'
export const TO =
  '\\s{1,3}(?:to|through|thru|till|until|bis|au|al|a|à|até|do|tot|sampai|hingga|đến|до|по|से|إلى|ถึง)\\s{1,3}'
export const AND = '\\s{1,3}(?:&|and|und|et|y|e|en|dan|i|a|и|ve|và|و|और|และ)\\s{1,3}'
/** A number that can only be a day or an hour: "13~15일", "March 13–15", "14~17시" */
const DAY_OR_HOUR = '\\d{1,2}(?:\\s{0,2}(?:[일日시時:(,)]|\\.(?!\\d)|$|st|nd|rd|th)|\\s)'
const DAY_OR_HOUR_BEFORE = '(?<![\\d-])\\d{1,2}(?:\\s?(?:[일日시時.]|st|nd|rd|th))?'

/** One way to join two ends, and what beyond it is an end, though one nobody can read */
interface Joint {
  after: RegExp
  before: RegExp
  unreadAfter: RegExp
  unreadBefore: RegExp
}
const joint = (sign: string, unreadAfter: string, unreadBefore: string): Joint => ({
  after: new RegExp(sign, 'y'),
  before: new RegExp(`(?<=(${sign}))`, 'y'),
  unreadAfter: new RegExp(unreadAfter, 'uy'),
  unreadBefore: new RegExp(`(?<=${unreadBefore})`, 'uy'),
})
const JOINTS: readonly Joint[] = [
  // with nothing beyond it a tilde leaves the period open: "~ 3. 13."
  joint(TILDE, '[\\p{L}\\p{N}(\\[]', '[\\p{L}\\p{N})\\].]'),
  // a dash also joins a date to other things: "3월 13일 - 시민회관"
  joint(DASH, DAY_OR_HOUR, DAY_OR_HOUR_BEFORE),
  joint(
    FROM,
    `[^\\n.]{1,20}까지|\\d{1,2}\\s{0,2}(?:일(?!${LASTING})|시(?!간))`,
    '[\\p{L}\\p{N})\\]]',
  ),
  joint(TO, '\\d', '\\d(?:st|nd|rd|th|\\.)?'),
]
/** Most dates are joined to nothing, which one look tells */
const MAY_JOIN_AFTER = /\s{0,3}[~∼〜\-–—―\u2212\p{L}]/uy
const MAY_JOIN_BEFORE = /(?<=[~∼〜\-–—―\u2212\p{L}\p{M}]\s{0,3})/uy

/** Between a date and the time of that day */
const SAME_DAY = /^(?:[\s,]{0,4}|\s?\(\s?)$/

/**
 * The other ends of the periods that the spot at `index` is an end of. A date looks past the
 * time beside it ("3. 13. 14:00 ~ 3. 14. 12:00"), and a time does not look at another day.
 */
function otherEnds(twin: string, spots: readonly Spot[], index: number): OtherEnd[] {
  const own = spots[index]!
  const ends: OtherEnd[] = []
  const together = (first: Spot | undefined, second: Spot | undefined) =>
    first?.kind === 'date' &&
    second?.kind === 'time' &&
    second.start - first.end < 5 &&
    SAME_DAY.test(twin.slice(first.end, second.start))

  const last = together(own, spots[index + 1]) ? index + 1 : index
  const { end } = spots[last]!
  if (matchAt(MAY_JOIN_AFTER, twin, end)) {
    const found = JOINTS.find(({ after }) => matchAt(after, twin, end))
    const at = found?.after.lastIndex ?? end
    const beyond = spots[last + 1]
    if (found && beyond?.start === at) {
      if (beyond.kind === own.kind) ends.push({ side: 'after', spot: beyond })
    } else if (found && matchAt(found.unreadAfter, twin, at)) {
      ends.push({ side: 'after', spot: null })
    }
  }

  if (!matchAt(MAY_JOIN_BEFORE, twin, own.start) || together(spots[index - 1], own)) return ends
  for (const { before, unreadBefore } of JOINTS) {
    const sign = matchAt(before, twin, own.start)?.[1]
    if (sign === undefined) continue
    const at = own.start - sign.length
    let beyond = spots[index - 1]
    if (beyond?.end === at) {
      if (own.kind === 'date' && together(spots[index - 2], beyond)) beyond = spots[index - 2]!
      if (beyond.kind === own.kind) ends.push({ side: 'before', spot: beyond })
    } else if (matchAt(unreadBefore, twin, at)) {
      ends.push({ side: 'before', spot: null })
    }
    break
  }
  return ends
}

// ---------------------------------------------------------------------------
// The order of the two ends

const inOrder = (first: Moment, second: Moment) =>
  typeof first === 'number'
    ? first <= (second as number)
    : isoDate(first) <= isoDate(second as CivilDate)

const isSame = (one: Moment, other: Moment) => inOrder(one, other) && inOrder(other, one)

/** The nearest day, later or earlier than `from`, that a date without a year can be */
function dateFrom(from: CivilDate, { year, month, day }: DateFind, later: boolean): CivilDate {
  if (year !== null) return { year, month, day }
  const same = { year: from.year, month, day }
  if (later ? inOrder(from, same) : inOrder(same, from)) return same
  return { ...same, year: from.year + (later ? 1 : -1) }
}

/** What a spot means as the other end of a period from `from`: "오후 2시~5시" ends at 17:00 */
function readFrom(from: Moment, spot: Spot, later: boolean): Moment | undefined {
  if (spot.kind === 'date')
    return spot.finds.length === 1 ? dateFrom(from as CivilDate, spot.finds[0]!, later) : undefined
  const minutes = spot.finds.map((find) => find.minutes)
  if (minutes.length === 1) return minutes[0]
  return minutes
    .filter((each) => (later ? each >= (from as number) : each <= (from as number)))
    .sort((a, b) => (later ? a - b : b - a))[0]
}

function spotsOf(dates: readonly DateFind[], times: readonly TimeFind[]): Spot[] {
  const spots: Spot[] = []
  const add = <F extends DateFind | TimeFind>(kind: Spot['kind'], finds: readonly F[]) => {
    for (const find of finds) {
      const last = spots.at(-1)
      if (last?.kind === kind && last.start === find.start) (last.finds as F[]).push(find)
      else spots.push({ kind, start: find.start, end: find.end, finds: [find] } as unknown as Spot)
    }
  }
  add('date', dates)
  add('time', times)
  return spots.sort((a, b) => a.start - b.start)
}

/** Marks the ends of a period that would run backwards, or whose other end cannot be read */
export function checkPeriods(
  twin: string,
  dates: readonly DateFind[],
  times: readonly TimeFind[],
  /** By where they start */
  places: ReadonlyMap<number, readonly Candidate[]>,
): void {
  const spots = spotsOf(dates, times)
  const at = ({ start, end }: Span) =>
    (places.get(start) ?? []).filter((place) => place.end === end && place.moment)
  /** What changes when the sure places are taken, as it stands before periods are looked at */
  const changes = (place: Candidate) => !place.current && (!place.reason || broken.has(place))
  const broken = new Set<Candidate>()

  const runsOn = ({ was, next }: NonNullable<Candidate['moment']>, { side, spot }: OtherEnd) => {
    if (!spot) return false
    const later = side === 'after'
    const stands = readFrom(was, spot, later)
    if (stands === undefined) return false
    const moves = at(spot).find((place) => changes(place) && isSame(place.moment!.was, stands))
    if (!moves) {
      // the word for the half of the day may stand at this end only
      const reads = spot.kind === 'time' ? readFrom(next, spot, later) : stands
      if (reads === undefined || !isSame(reads, stands)) return false
    }
    const other = moves?.moment!.next ?? stands
    return later ? inOrder(next, other) : inOrder(other, next)
  }

  spots.forEach((spot, index) => {
    for (const place of at(spot)) {
      if (!changes(place)) continue
      if (otherEnds(twin, spots, index).every((end) => runsOn(place.moment!, end))) continue
      doubt(place, 'range')
      broken.add(place)
    }
  })
}

// ---------------------------------------------------------------------------

const LISTED = '\\s{0,2}(?:[,·ㆍ]|및|과|와|또는)\\s{0,3}'
const DAY_AFTER = new RegExp(
  `(${LISTED}(?=\\d{1,2}(?:\\s{0,2}일(?!${LASTING})|\\.?\\s?\\([월화수목금토일]|st|nd|rd|th|${AND}))|${AND})` +
    '\\d{1,2}(?!\\d|[.:]\\d)',
  'y',
)
const DAY_BEFORE = new RegExp(`(?<=(?<![\\d.,:/-])\\d{1,2}(?:st|nd|rd|th|er|\\.)?${AND})`, 'y')
/** "3월 13일, 14일", "13 and 14 March": another day takes its month from this date */
export function sharesMonth(twin: string, date: Span, inDate: (span: Span) => boolean): boolean {
  const after = matchAt(DAY_AFTER, twin, date.end)
  const start = date.end + (after?.[1]!.length ?? 0)
  if (after && !inDate({ start, end: date.end + after[0].length })) return true
  return matchAt(DAY_BEFORE, twin, date.start) !== null
}

const AMOUNT_JOINT = '[-–—~∼〜]\\s{0,2}'
const AMOUNT_AFTER = new RegExp(
  `\\s{0,2}${AMOUNT_JOINT}[₩￦$€£¥]?\\d[\\d,.]{0,20}\\s{0,2}(?:[십백천만억조원₩￦$€£¥]|달러|유로|엔|$)`,
  'y',
)
const AMOUNT_BEFORE = new RegExp(`(?<=[\\d십백천만억조원]\\s{0,2}${AMOUNT_JOINT})`, 'y')

/** Whether an amount is one side of a range: "7-10만 원", "100만 원~125만 원" */
export const inAmountRange = (twin: string, { start, end }: Span) =>
  matchAt(AMOUNT_AFTER, twin, end) !== null || matchAt(AMOUNT_BEFORE, twin, start) !== null
