import type { Lang } from '@genoffice/i18n'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleDone,
  ProposedShared,
  StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import type { ReadProposals } from '../bundle/proposals'
import type { BundleService } from '../bundle/service'
import { readShort } from '../bundle/shared-items'
import type { ProposedItem } from '../bundle/state'
import { parseShared, sameValue, sayValue } from '../bundle/values'
import type { HeldValue } from '../bundle/values/types'
import { sharedInWords } from '../trust'
import type { StoredValue } from './records'

/**
 * The values of the work: the shared content as the plan shows it, what goes into the shared
 * content at the start, and what of it a document's AI is told. What is told is decided by the
 * shared content itself (`toldTo`), after the values are in it: a person may type one that
 * stands hidden in a document.
 */

export interface ValuesDeps {
  bundles: Pick<BundleService, 'readProposed' | 'propose' | 'sharedItems' | 'toldTo' | 'takeValues'>
  /** The person uses the project with its instructions: an AI may know its shared content */
  isTrusted(projectId: ProjectId): boolean
  language(): Lang
  newId(): string
}

type Proposed = Readonly<Extract<ReadProposals, { status: 'ok' }>['items']>
type Held = Pick<StoredSharedItem, 'kind'> & HeldValue

const lineOf = (item: Pick<StoredSharedItem, 'name' | 'kind'> & HeldValue): string => {
  const { name, kind, text, short } = sharedInWords(item)
  return `${name || kind}: ${text}${short ? ` (short form: ${short})` : ''}`
}

const isSame = (item: Held, other: HeldValue): boolean =>
  sameValue(item.kind, item, other) && (item.short ?? '') === (other.short ?? '')

export class WorkValues {
  constructor(private readonly deps: ValuesDeps) {}

  read(projectId: ProjectId, given: readonly ProposedShared[]): Promise<ReadProposals> {
    return this.deps.bundles.readProposed(projectId, given)
  }

  /** The whole shared content, and what the AI proposes for it */
  async forPlan(projectId: ProjectId, proposed: Proposed): Promise<StoredValue[]> {
    const [items, told] = await this.known(projectId)
    const { newId } = this.deps
    const values = items.map((item) => this.shown(newId(), item, told))
    for (const { item } of proposed) {
      const value = this.withNew({ id: newId(), name: item.name, kind: item.kind }, item)
      const at = values.findIndex(({ sharedId }) => sharedId !== undefined && sharedId === item.id)
      const known = items[at]
      if (known && isSame({ ...known }, item)) continue
      if (at < 0) values.push(value)
      else values[at] = { ...values[at]!, ...this.changeOf(value) }
    }
    return values
  }

  /**
   * The same after the shared content changed under the plan. Values the person sees keep their
   * ids and their order
   */
  async renewed(projectId: ProjectId, values: readonly StoredValue[]): Promise<StoredValue[]> {
    const [items, told] = await this.known(projectId)
    const left = new Map(items.map((item) => [item.id, item]))
    const kept = values.flatMap((value): StoredValue[] => {
      if (value.sharedId === undefined) return [value]
      const item = left.get(value.sharedId)
      if (item && item.kind === value.kind) {
        left.delete(value.sharedId)
        return [{ ...this.shown(value.id, item, told), ...this.changeOf(value) }]
      }
      // the item is gone: a value the person or the AI gave for it makes a new one
      const { sharedId: _id, now: _now, keptFromAi: _kept, ...rest } = value
      return value.to === undefined ? [] : [rest]
    })
    return [...kept, ...[...left.values()].map((item) => this.shown(this.deps.newId(), item, told))]
  }

  /** `value` with what the person typed; null when that cannot be read. Nothing typed: as it is */
  edited(value: StoredValue, raw: string, short: string | undefined): StoredValue | null {
    const { to: _to, raw: _raw, ...rest } = value
    if (!raw.trim()) return value.sharedId === undefined ? null : rest
    const held = parseShared(value.kind, raw, value.currency)
    const shortForm =
      held && value.kind === 'text' ? readShort(short ?? value.short, held.value) : ''
    if (!held || shortForm === null) return null
    return this.withNew(rest, { ...held, ...(shortForm && { short: shortForm }) })
  }

  /**
   * What the start writes into the shared content, by the values that are changed; `invalid`:
   * the id of one that cannot be read
   */
  changes(values: readonly StoredValue[]): { items: ProposedItem[] } | { invalid: string } {
    const items: ProposedItem[] = []
    for (const value of values) {
      if (value.to === undefined) continue
      const { sharedId, name, kind, raw = '', currency, short } = value
      const held = parseShared(kind, raw, currency)
      if (!held) return { invalid: value.id }
      items.push({
        ...(sharedId && { id: sharedId }),
        name,
        kind,
        ...held,
        ...(short && { short }),
      })
    }
    return { items }
  }

  take(projectId: ProjectId, items: readonly ProposedItem[]): Promise<BundleDone> {
    return items.length > 0
      ? this.deps.bundles.takeValues(projectId, items)
      : Promise.resolve({ status: 'ok' })
  }

  /** The lines of the changes, once they are in the shared content, that an AI may be told */
  async told(
    projectId: ProjectId,
    changed: readonly ProposedItem[],
    values: readonly StoredValue[],
  ): Promise<string[]> {
    if (changed.length === 0) return []
    const isKept = ({ id }: ProposedItem) =>
      id !== undefined && values.some((value) => value.sharedId === id && value.keptFromAi)
    const free = changed.filter((item) => !isKept(item))
    if (!this.deps.isTrusted(projectId)) {
      // nothing of the shared content is told; a value that is new belongs to this work alone
      return free.filter(({ id }) => id === undefined).map(lineOf)
    }
    const [items, told] = await this.known(projectId)
    return free
      .filter((item) =>
        items.some(
          (one) =>
            told.has(one.id) &&
            (item.id === undefined ? one.name === item.name : one.id === item.id) &&
            one.kind === item.kind &&
            isSame({ ...one }, item),
        ),
      )
      .map(lineOf)
  }

  /** The lines of values the AI gave itself, for work that starts without a plan */
  toldAtOnce(proposed: Proposed): string[] {
    return proposed.flatMap(({ item, isHeldBack }) => (isHeldBack ? [] : [lineOf(item)]))
  }

  propose(projectId: ProjectId, given: readonly ProposedShared[]) {
    return this.deps.bundles.propose(projectId, given)
  }

  private async known(
    projectId: ProjectId,
  ): Promise<[readonly StoredSharedItem[], ReadonlySet<string>]> {
    const items = (await this.deps.bundles.sharedItems(projectId)) ?? []
    return [items, items.length > 0 ? await this.deps.bundles.toldTo(projectId) : new Set()]
  }

  private shown(id: string, item: StoredSharedItem, told: ReadonlySet<string>): StoredValue {
    const { id: sharedId, name, kind, currency, short } = item
    return {
      ...{ id, sharedId, name, kind },
      now: sayValue(kind, item, this.deps.language()),
      ...(currency && { currency }),
      ...(short && { short }),
      ...(!told.has(sharedId) && { keptFromAi: true as const }),
    }
  }

  private withNew(value: StoredValue, held: HeldValue): StoredValue {
    const { currency: _currency, short: _short, ...rest } = value
    return {
      ...rest,
      to: sayValue(value.kind, held, this.deps.language()),
      raw: String(held.value),
      ...(held.currency && { currency: held.currency }),
      ...(held.short && { short: held.short }),
    }
  }

  private changeOf({ to, raw, currency, short }: StoredValue): Partial<StoredValue> {
    if (to === undefined) return {}
    // a new text has the short form it came with, or none
    return { to, raw, currency, short }
  }
}
