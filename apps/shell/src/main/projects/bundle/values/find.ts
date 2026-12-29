/**
 * Where the current and the old values of the shared content are written in one
 * paragraph, and what the current value looks like in the notation of each place.
 *
 * Finding goes by meaning. A place is `sure` when it can only be that value and the new
 * text is right as it stands; whatever leaves a doubt makes it a place to `check`, with
 * the reason. Places come in the order of the text and do not overlap, except where two
 * items have, or had, the same value: then each has a place of its own there, and
 * `others` names the other item. Where both become the same text, one place stands for
 * both: it has `others` and no reason.
 */
import { doubt, type Candidate } from './candidate'
import { amountPlaces, datePlaces, textPlaces, timePlaces } from './candidates'
import { readDates } from './date'
import { currencyOf } from './held'
import { checkPeriods } from './periods'
import { addressesIn, insideOf, keepLongest, plainTwin, type Span } from './scan'
import { particleAfter } from './text'
import { readTimes } from './time'
import type { CheckReason, FoundPlace, HeldValue, SharedKind, SharedValue } from './types'

/** Settles whose place it is where several items have, or had, the value of one place */
function settle(spot: readonly Candidate[]): readonly Candidate[] {
  if (spot.length < 2) return spot
  const seen = new Set<SharedValue>()
  const currentFirst = [...spot].sort((a, b) => Number(b.current) - Number(a.current))
  const mine = currentFirst.filter(({ item }) => !seen.has(item) && seen.add(item))
  const holders = mine.filter(({ current }) => current)
  const olds = mine.filter(({ current }) => !current)
  const rivals = holders.length ? holders : olds
  if (rivals.length > 1 || holders.length)
    for (const old of olds)
      old.others = rivals.flatMap(({ item }) => (item === old.item ? [] : item.id))
  if (!holders.length && olds.every(({ now }) => now === olds[0]!.now)) {
    // one place for all of them, as certain as the most certain reading
    return [olds.find(({ reason }) => !reason) ?? olds[0]!]
  }
  for (const old of olds) doubt(old, holders.length ? 'same-as-other' : 'two-items')
  return mine
}

/** "시민회관은" → "문화센터는": the particle belongs to the place when it has to change */
function takeParticles(text: string, spot: readonly Candidate[]): void {
  const olds = spot.filter(({ current }) => !current)
  const fixes = olds.map((old) => {
    const was = text.slice(old.start, old.end)
    const spoken = old.item.kind === 'text' || /[가-힣]$/.test(was)
    return spoken ? particleAfter(text, old.end, was, old.now) : null
  })
  const particle = fixes.find((fix) => fix)?.was
  if (!particle) return
  // the places of two items over the same characters stay equally long
  olds.forEach((old, i) => {
    old.end += particle.length
    old.now += fixes[i]?.now ?? particle
  })
}

/** Every place in `text` that holds a current or an old value of `shared` */
export function findPlaces(text: string, shared: readonly SharedValue[]): FoundPlace[] {
  const twin = plainTwin(text)
  const kinds = new Set(shared.map(({ kind }) => kind))
  // a period may join dates and times, so either kind needs both
  const momentous = kinds.has('date') || kinds.has('time')
  const readsDates = momentous ? readDates(text) : []
  const readsTimes = momentous ? readTimes(text) : []
  const amounts = kinds.has('amount') ? amountPlaces(text, twin, shared) : []
  const texts = kinds.has('text') ? textPlaces(text, shared) : []
  if (!readsDates.length && !readsTimes.length && !amounts.length && !texts.length) return []

  const skip = insideOf(addressesIn(text))
  const counted = <T extends Span>(finds: readonly T[]) => finds.filter((find) => !skip(find))
  const dates = counted(readsDates)
  const times = counted(readsTimes)
  const candidates = keepLongest([
    ...datePlaces(text, twin, dates, shared, skip),
    ...timePlaces(times, shared),
    ...counted(amounts),
    ...counted(texts),
  ])
  const settled = new Map<number, readonly Candidate[]>()
  for (let i = 0, next; i < candidates.length; i = next) {
    const { start } = candidates[i]!
    for (next = i + 1; candidates[next]?.start === start;) next++
    settled.set(start, settle(candidates.slice(i, next)))
  }
  if (momentous) checkPeriods(twin, dates, times, settled)

  const order = new Map(shared.map((item, i) => [item, i]))
  const places: FoundPlace[] = []
  for (const spot of settled.values()) {
    takeParticles(text, spot)
    const inOrder =
      spot.length < 2 ? spot : [...spot].sort((a, b) => order.get(a.item)! - order.get(b.item)!)
    for (const { item, start, end, now, held, reason, others, current } of inOrder) {
      const was = text.slice(start, end)
      const tier = reason ? 'check' : 'sure'
      const place: FoundPlace = { sharedId: item.id, start, end, was, now, held, tier, current }
      if (reason) place.reason = reason
      if (others) place.others = others
      places.push(place)
    }
  }
  return places
}

/** Doubts about the new text itself, wherever it goes */
const NOT_EXACT: readonly (CheckReason | undefined)[] = ['inexact', 'no-short', 'unknown-weekday']

/** The new value in a notation of our own, where that of the place is not known */
function plainly(kind: SharedKind, now: HeldValue): string {
  if (kind !== 'amount') return String(now.value)
  const figure = Number(now.value).toLocaleString('en-US', { maximumFractionDigits: 0 })
  return currencyOf(now) === 'KRW' ? `${figure}원` : `${figure} ${currencyOf(now)}`
}

/**
 * Writes `now` the way `wasText` writes `was`. `exact` is false where the notation cannot
 * say the new value as it says the old one, or is not known at all.
 */
export function writeLike(
  wasText: string,
  kind: SharedKind,
  was: HeldValue,
  now: HeldValue,
): { text: string; exact: boolean } {
  const { value, currency, short } = now
  const places = findPlaces(wasText, [{ id: '', kind, value, currency, short, was: [was] }])
  if (!places.length) return { text: plainly(kind, now), exact: false }
  let text = ''
  let at = 0
  for (const place of places) {
    text += wasText.slice(at, place.start) + (place.current ? place.was : place.now)
    at = place.end
  }
  return {
    text: text + wasText.slice(at),
    exact: !places.some(({ reason }) => NOT_EXACT.includes(reason)),
  }
}
