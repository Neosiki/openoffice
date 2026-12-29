import type { WorkState } from '@genoffice/project-store/work-api'
import type { StoredJob, StoredOrder } from './records'

/** The order in which the documents of a project are written */

/** The documents it needs that are not done; one that was taken off is not needed any more */
export function needs(
  order: StoredOrder,
  job: StoredJob,
  isOver = (needed: StoredJob) => needed.state.kind === 'done',
): StoredJob[] {
  return order.jobs.filter((other) => job.after.includes(other.id) && !isOver(other))
}

const answeredAt = ({ state }: StoredJob) =>
  state.kind === 'waiting' ? (state.first ?? Infinity) : Infinity

/** The documents that may start, the next one first: answered ones, then as they were planned */
export function inLine(
  orders: readonly StoredOrder[],
  isOver?: (needed: StoredJob) => boolean,
): StoredJob[] {
  return orders
    .flatMap((order) =>
      order.jobs.filter(
        (job) => job.state.kind === 'waiting' && needs(order, job, isOver).length === 0,
      ),
    )
    .sort((a, b) => (answeredAt(a) === answeredAt(b) ? 0 : answeredAt(a) - answeredAt(b)))
}

export type WaitsFor = NonNullable<Extract<WorkState, { kind: 'waiting' }>['for']>
export type Held = ReadonlyMap<string, 'memory' | 'connection'>

/** What each waiting document of a project waits for, by its id; no entry: for nothing */
export function waitsFor(
  orders: readonly StoredOrder[],
  held: Held,
  oneByOne: boolean,
): Map<string, WaitsFor> {
  const waits = new Map<string, WaitsFor>()
  for (const order of orders) {
    for (const job of order.jobs) {
      if (job.state.kind !== 'waiting') continue
      const needed = needs(order, job)
      // a stopped one holds it longest: the person has to do something about it
      const last = needed.find(({ state }) => state.kind === 'stopped') ?? needed.at(-1)
      const reason = held.get(job.id)
      if (last) waits.set(job.id, { how: 'after', name: last.name })
      else if (reason) waits.set(job.id, { how: reason })
    }
  }
  if (!oneByOne) return waits

  // each comes after the one before it, as far as nothing stopped or open is in between
  const ahead = new Set<string>()
  let before: string | undefined
  for (const { id, name, state } of orders.flatMap(({ jobs }) => jobs)) {
    if (state.kind !== 'writing') continue
    ahead.add(id)
    before = name
  }
  const isOver = ({ id, state }: StoredJob) => state.kind === 'done' || ahead.has(id)
  for (;;) {
    const next = inLine(orders, isOver).find(({ id }) => !ahead.has(id))
    if (!next) return waits
    if (before !== undefined) waits.set(next.id, { how: 'turn', name: before })
    ahead.add(next.id)
    before = next.name
  }
}
