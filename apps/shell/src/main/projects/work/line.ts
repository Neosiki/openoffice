import type { WaitsForDocument, WorkState } from '@genoffice/project-store/work-api'
import type { StoredJob, StoredOrder } from './records'

/** The order in which the documents of a project are written */

const isDone = ({ state }: StoredJob) => state.kind === 'done'

/** One document is one, however a system spells its path */
export const samePath = (a: string, b: string): boolean =>
  a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()

/** The documents it needs that are not done; one that was taken off is not needed any more */
export function needs(
  order: StoredOrder,
  job: StoredJob,
  isOver: (needed: StoredJob) => boolean = isDone,
): StoredJob[] {
  return order.jobs.filter((other) => job.after.includes(other.id) && !isOver(other))
}

/** Work that was asked for before changes the same document and is not over */
function isBehind(
  orders: readonly StoredOrder[],
  { id, how, base }: StoredJob,
  isOver: (needed: StoredJob) => boolean = isDone,
): boolean {
  if (how !== 'edit' || base === undefined) return false
  const jobs = orders.flatMap((order) => order.jobs)
  return jobs
    .slice(
      0,
      jobs.findIndex((job) => job.id === id),
    )
    .some(
      (other) =>
        other.how === 'edit' &&
        other.base !== undefined &&
        samePath(other.base, base) &&
        !isOver(other),
    )
}

const answeredAt = ({ state }: StoredJob) =>
  state.kind === 'waiting' ? (state.first ?? Infinity) : Infinity

/**
 * The documents that may start, the next one first: answered ones, then as they were planned.
 * One whose changes are made does not start any more
 */
export function inLine(
  orders: readonly StoredOrder[],
  isOver?: (needed: StoredJob) => boolean,
): StoredJob[] {
  return orders
    .flatMap((order) =>
      order.jobs.filter(
        (job) =>
          job.state.kind === 'waiting' &&
          !job.ready &&
          needs(order, job, isOver).length === 0 &&
          !isBehind(orders, job, isOver),
      ),
    )
    .sort((a, b) => (answeredAt(a) === answeredAt(b) ? 0 : answeredAt(a) - answeredAt(b)))
}

export type WaitsFor = NonNullable<Extract<WorkState, { kind: 'waiting' }>['for']>
export type Held = ReadonlyMap<string, 'memory' | 'connection'>
/** What keeps the documents that exist, by the id of the work on them */
export type Kept = ReadonlyMap<string, WaitsForDocument>

/** What keeps each waiting document that exists from being changed, by its id */
export function keptDocuments(
  orders: readonly StoredOrder[],
  kept: Kept,
): Map<string, WaitsForDocument> {
  const reasons = new Map<string, WaitsForDocument>()
  for (const order of orders) {
    for (const job of order.jobs) {
      if (job.state.kind !== 'waiting' || needs(order, job).length > 0) continue
      const reason = isBehind(orders, job) ? 'same-document' : kept.get(job.id)
      if (reason) reasons.set(job.id, reason)
    }
  }
  return reasons
}

/** What each waiting document of a project waits for, by its id; no entry: for nothing */
export function waitsFor(
  orders: readonly StoredOrder[],
  held: Held,
  oneByOne: boolean,
  kept: Kept = new Map(),
): Map<string, WaitsFor> {
  const documents = keptDocuments(orders, kept)
  const waits = new Map<string, WaitsFor>()
  for (const order of orders) {
    for (const job of order.jobs) {
      if (job.state.kind !== 'waiting') continue
      const needed = needs(order, job)
      // a stopped one holds it longest: the person has to do something about it
      const last = needed.find(({ state }) => state.kind === 'stopped') ?? needed.at(-1)
      const reason = held.get(job.id)
      const document = documents.get(job.id)
      if (last) waits.set(job.id, { how: 'after', name: last.name })
      else if (document) waits.set(job.id, { how: document, ready: job.ready !== undefined })
      else if (reason) waits.set(job.id, { how: reason })
    }
  }
  if (!oneByOne) return waits

  // each comes after the one before it, as far as nothing stopped, open or kept is in between
  const ahead = new Set<string>()
  let before: string | undefined
  for (const { id, name, state } of orders.flatMap(({ jobs }) => jobs)) {
    if (state.kind !== 'writing') continue
    ahead.add(id)
    before = name
  }
  const isOver = (job: StoredJob) => isDone(job) || ahead.has(job.id)
  for (;;) {
    const next = inLine(orders, isOver).find(({ id }) => !ahead.has(id) && !kept.has(id))
    if (!next) return waits
    // the one before it on the same document says more than its turn
    if (before !== undefined && documents.get(next.id) === undefined) {
      waits.set(next.id, { how: 'turn', name: before })
    }
    ahead.add(next.id)
    before = next.name
  }
}
