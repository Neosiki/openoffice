/**
 * Sheet cells that hold a date, a time or a number instead of text. They are compared by
 * value: how the workbook shows them is a matter of their format, and stays.
 */
import type { CheckReason, SharedKind } from '@genoffice/project-store/bundle-api'
import { parseCell } from './files/sheet-refs'
import type { TextUnit, TypedEdit } from './files/types'
import { civilDate, isoDate } from './values/calendar'
import { amountOf, heldBy, minutesOf, onePerItem, type Held } from './values/held'
import type { SharedValue } from './values/types'

type Kind = Exclude<SharedKind, 'text'>
type Value = string | number

/** One date, time or number of a cell. A cell with a date and a time in it has two. */
export interface TypedPart {
  kind: Kind
  value: Value
  start: number
  end: number
}

export function typedParts({ typed, text }: TextUnit): TypedPart[] {
  if (!typed) return []
  const part = (kind: Kind, value: Value, start = 0, end = text.length) => ({
    kind,
    value,
    start,
    end,
  })
  if (typed.kind === 'number') return [part('amount', typed.value)]
  if (typed.kind !== 'datetime') return [part(typed.kind, typed.value)]
  const [date = '', time = ''] = text.split(' ')
  return [part('date', date, 0, date.length), part('time', time, date.length + 1)]
}

/** A value of a shared item in a cell; the offsets are those of the unit's text */
export interface TypedPlace {
  sharedId: string
  start: number
  end: number
  was: string
  now: string
  held: Value
  current: boolean
  reason?: CheckReason
  others?: string[]
  edit: TypedEdit
}

/** The same date in more rows of a column than this is a ledger or a rota */
const FEW_ROWS = 3

const editFor = (unitId: string, kind: Kind, now: Value): TypedEdit => {
  if (kind === 'amount') return { unitId, number: Number(now) }
  return kind === 'date' ? { unitId, date: String(now) } : { unitId, time: String(now) }
}

export class TypedCells {
  private readonly held: Record<Kind, ReadonlyMap<Value, readonly Held<Value>[]>>
  /** In how many rows of a column a date stands */
  private readonly rows = new Map<string, number>()

  constructor(shared: readonly SharedValue[], units: readonly TextUnit[]) {
    const by = (kind: Kind, read: (value: Value) => Value | null) =>
      heldBy(
        shared,
        kind,
        ({ value }) => read(value),
        (value) => value,
      )
    this.held = {
      date: by('date', (value) => {
        const date = civilDate(value)
        return date && isoDate(date)
      }),
      time: by('time', (value) => (minutesOf(value) === null ? null : String(value))),
      amount: by('amount', (value) => amountOf({ value })),
    }
    if (this.held.date.size === 0) return
    for (const unit of units) {
      for (const { kind, value } of typedParts(unit)) {
        if (kind !== 'date' || !this.held.date.has(value)) continue
        const key = columnKey(unit, value)
        this.rows.set(key, (this.rows.get(key) ?? 0) + 1)
      }
    }
  }

  placesIn(unit: TextUnit): TypedPlace[] {
    return typedParts(unit).flatMap((part) => {
      const here = onePerItem(this.held[part.kind].get(part.value) ?? [])
      return here.length ? this.placesOf(unit, part, here) : []
    })
  }

  private placesOf(
    unit: TextUnit,
    { kind, value, start, end }: TypedPart,
    here: readonly Held<Value>[],
  ): TypedPlace[] {
    const current = here.filter((held) => held.current)
    const old = here.filter((held) => !held.current)
    // as in a text: who holds the value now comes first, then who else had it
    const rivals = current.length ? current : old
    const others = (own: Held<Value>) =>
      rivals.flatMap(({ item }) => (item === own.item ? [] : [item.id]))
    const isShared = current.length > 0 || old.length > 1
    const isOne = !current.length && old.every(({ now }) => now === old[0]!.now)
    const doubt: CheckReason | undefined =
      kind === 'amount'
        ? 'number-cell'
        : kind === 'date' && (this.rows.get(columnKey(unit, value)) ?? 0) > FEW_ROWS
          ? 'repeated-column'
          : undefined

    const place = (held: Held<Value>): TypedPlace => {
      const contested = isShared && !held.current && !isOne
      const reason = !contested ? doubt : current.length ? 'same-as-other' : 'two-items'
      return {
        sharedId: held.item.id,
        start,
        end,
        was: unit.text.slice(start, end),
        now: held.current ? '' : String(held.now),
        held: held.source.value,
        current: held.current,
        ...(reason && { reason }),
        ...(isShared && !held.current && { others: others(held) }),
        edit: editFor(unit.id, kind, held.now),
      }
    }
    return (isOne ? old.slice(0, 1) : here).map(place)
  }
}

function columnKey({ where }: TextUnit, value: Value): string {
  return `${where.sheet}\n${parseCell(where.cell ?? '')?.column}\n${value}`
}
