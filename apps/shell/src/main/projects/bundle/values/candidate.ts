/** A place in the making: what it holds, what is written there, and what is not certain yet */
import type { CivilDate } from './calendar'
import type { Span } from './scan'
import type { CheckReason, SharedValue } from './types'

/** Dates and times, which can stand at the ends of a period */
export type Moment = CivilDate | number

export interface Candidate extends Span {
  item: SharedValue
  current: boolean
  /** The new text, '' where the current value stands */
  now: string
  /** The value of the item that is written here */
  held: string | number
  reason?: CheckReason
  others?: string[]
  /** Dates and times: the value here now, and the one after aligning */
  moment?: { was: Moment; next: Moment }
}

/** The strongest first: the one that is shown when a place has more */
const REASONS: readonly CheckReason[] = [
  'same-as-other',
  'two-items',
  'no-short',
  'inexact',
  'day-month-order',
  'other-year-word',
  'other-year-nearby',
  'wrong-weekday',
  'unknown-weekday',
  'two-digit-year',
  'no-weekday',
  'no-meridiem',
  'bare-number',
  'part-of-word',
  'range',
]

export function doubt(candidate: Candidate, reason: CheckReason | false | undefined): void {
  if (!reason) return
  const { reason: known } = candidate
  if (!known || REASONS.indexOf(reason) < REASONS.indexOf(known)) candidate.reason = reason
}
