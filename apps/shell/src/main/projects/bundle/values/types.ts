/**
 * What the value finder (dates, times, amounts, texts) takes and gives. Pure
 * types: the finder reads one paragraph's text at a time and knows no document.
 */
import type {
  CheckReason,
  HeldValue,
  PlaceTier,
  SharedKind,
} from '@genoffice/project-store/bundle-api'

export type { CheckReason, HeldValue, PlaceTier, SharedKind }

/** What the finder needs to know of one shared item */
export interface SharedValue extends HeldValue {
  id: string
  kind: SharedKind
  /** newest first */
  was: HeldValue[]
}

/** One written occurrence in a paragraph's text (UTF-16 offsets) */
export interface FoundPlace {
  sharedId: string
  start: number
  end: number
  was: string
  /** the text that takes its place, in the notation used here; '' when it holds the current value */
  now: string
  /** the value of the item this place holds, current or old, as its `HeldValue.value` */
  held: string | number
  tier: PlaceTier
  /**
   * Set for a `check` place. `repeated-column`, `number-cell` and `kept-before`
   * do not come from the text: the service sets them.
   */
  reason?: CheckReason
  /** the items the reason names */
  others?: string[]
  /** true when it holds the current value, false when it holds an old one */
  current: boolean
}

/** A text that may be an old value in a notation the finder does not know; never changed */
export interface NearMiss {
  sharedId: string
  start: number
  end: number
  text: string
}

/** A date, time or amount as written anywhere in a text (the suggestions and the save check) */
export interface WrittenValue {
  kind: Exclude<SharedKind, 'text'>
  /** null for a date without a year (`monthDay` says which day) */
  value: string | number | null
  /** `MM-DD`, dates only */
  monthDay?: string
  /** 0 (Sunday) to 6, when one is written beside it */
  weekday?: number
  currency?: string
  start: number
  end: number
  text: string
}
