import type { ProjectId } from '@genoffice/project-store'
import {
  SHARED_LIMITS,
  type BundleDone,
  type ProposalView,
  type ProposedShared,
  type ProposeResult,
  type SharedKind,
  type StoredBundle,
  type StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import type { Lang } from '@genoffice/i18n'
import { sharedInWords } from '../trust'
import { itemOf, readName, readShort } from './shared-items'
import type { BundleState, ProposedItem } from './state'
import { parseShared, sayValue } from './values'
import type { HeldValue } from './values/types'

/**
 * Changes of the shared content an AI proposes. They wait here until the person decides on a
 * card; nothing of the project changes before. The answers go back to the AI, so they are made
 * of what it gave and of what it was told: not of a current value, and not of an item it was
 * not told about, whose very existence would say that a value is held back.
 */

const FROM_CHARS = 200

export interface ProposalsDeps {
  state: BundleState
  newId(): string
  language(): Lang
  /** The bundle as it is now; null when the project is gone */
  bundleOf(projectId: ProjectId): Promise<StoredBundle | null>
  /** The ids of the shared items an AI that asks from the project's tab is told about */
  toldTo(projectId: ProjectId): Promise<ReadonlySet<string>>
  /** What a new amount starts with */
  currencyOf(projectId: ProjectId): string
  /** Takes the values over the way the person's own change does, all in one write */
  take(projectId: ProjectId, items: readonly ProposedItem[]): Promise<BundleDone>
}

const WHAT: Record<SharedKind, string> = {
  date: 'a date with its year, such as 2027-03-21',
  time: 'a time of day, such as 13:30',
  amount: 'a whole amount greater than zero, such as 1,180,000 with its currency',
  text: `one line of at most ${SHARED_LIMITS.textChars} characters`,
}

/** What an AI gave, as it would be taken over */
export type ReadProposals =
  | {
      status: 'ok'
      /** `isHeldBack`: it changes an item the AI was not told about, which only the person may know */
      items: { item: ProposedItem; isHeldBack: boolean }[]
      /** As it goes back to the AI */
      answers: { name: string; kind: SharedKind; to: string }[]
    }
  | { status: 'invalid'; why: string }

const invalid = (why: string) => ({ status: 'invalid', why }) as const

const same = (a: string, b: string) =>
  a.normalize('NFC').trim().toLowerCase() === b.normalize('NFC').trim().toLowerCase()

/** The value without the item's currency when the AI did not name one: that is not its to know */
function readValue(
  { kind, raw, currency }: ProposedShared,
  fallback: string,
): { held: HeldValue; said: string } | null {
  const held = parseShared(kind, raw, currency)
  if (!held) return null
  if (kind !== 'amount') return { held, said: String(held.value) }
  // a number alone takes any currency it is asked for
  const isNamed = !['USD', 'EUR'].every((code) => parseShared(kind, raw, code)?.currency === code)
  if (currency || isNamed) return { held, said: sharedInWords({ ...held, name: '', kind }).text }
  return {
    held: { value: held.value, currency: fallback },
    said: held.value.toLocaleString('en-US'),
  }
}

export class Proposals {
  private readonly settling = new Set<string>()

  constructor(private readonly deps: ProposalsDeps) {}

  async propose(projectId: ProjectId, given: readonly ProposedShared[]): Promise<ProposeResult> {
    const read = await this.read(projectId, given)
    if (read.status !== 'ok') return read
    const proposalId = this.deps.newId()
    const items = read.items.map(({ item }) => item)
    this.deps.state.change(projectId, ({ proposals }) => {
      proposals.push({ id: proposalId, state: 'open', items })
    })
    return { status: 'ok', proposalId, items: read.answers }
  }

  async read(projectId: ProjectId, items: readonly ProposedShared[]): Promise<ReadProposals> {
    if (items.length === 0) return invalid('No change was given.')
    if (items.length > SHARED_LIMITS.proposed) {
      return invalid(`At most ${SHARED_LIMITS.proposed} changes can be proposed at once.`)
    }
    const bundle = await this.deps.bundleOf(projectId)
    if (!bundle) return invalid('The project is not there any more.')
    const told = await this.deps.toldTo(projectId)

    const proposed: { item: ProposedItem; isHeldBack: boolean }[] = []
    const answers: { name: string; kind: SharedKind; to: string }[] = []
    for (const item of items) {
      const target = this.targetOf(item, bundle, told)
      if ('why' in target) return target
      const { known, name } = target
      const isAgain = ({ item: other }: { item: ProposedItem }) =>
        item.id === undefined
          ? same(other.name, name) && other.kind === item.kind
          : other.id === known?.id
      if (proposed.some(isAgain)) {
        return invalid(`"${name}" was given twice.`)
      }
      const read = readValue(item, known?.currency ?? this.deps.currencyOf(projectId))
      if (!read) return invalid(`The value of "${name}" cannot be read. Give ${WHAT[item.kind]}.`)
      const short = item.kind === 'text' ? readShort(item.short, read.held.value) : ''
      if (short === null) {
        const { shortMinChars, shortChars } = SHARED_LIMITS
        return invalid(
          `The short form of "${name}" must have ${shortMinChars} to ${shortChars} characters.`,
        )
      }
      const from = item.from?.replace(/\s+/g, ' ').trim().slice(0, FROM_CHARS)
      proposed.push({
        item: {
          ...(known && { id: known.id }),
          name,
          kind: item.kind,
          ...read.held,
          ...(short && { short }),
          ...(from && { from }),
        },
        isHeldBack: known !== undefined && !told.has(known.id),
      })
      answers.push({ name, kind: item.kind, to: read.said })
    }
    return { status: 'ok', items: proposed, answers }
  }

  /**
   * The item a change is about, by its id or by its name; none for a new one. An item the AI
   * was not told about is taken by its name without a word, and refuses nothing.
   */
  private targetOf(
    { id, name, kind }: ProposedShared,
    { shared }: StoredBundle,
    told: ReadonlySet<string>,
  ): { known?: StoredSharedItem; name: string } | { status: 'invalid'; why: string } {
    const isTold = (item: StoredSharedItem) => told.has(item.id)
    if (id !== undefined) {
      const known = shared.find((item) => item.id === id && isTold(item))
      if (!known) return invalid('There is no shared item with this id. Name it instead.')
      if (known.kind !== kind) return invalid(`"${known.name}" is ${known.kind}, not ${kind}.`)
      return { known, name: known.name }
    }
    const given = readName(name ?? '')
    if (!given) {
      return invalid(`Each change needs a name of at most ${SHARED_LIMITS.nameChars} characters.`)
    }
    const named = shared.filter((item) => same(item.name, given))
    const fits = (item: StoredSharedItem) => item.kind === kind
    const toldOnes = named.filter(isTold)
    const [fitting, another] = toldOnes.filter(fits)
    if (another) {
      return invalid(
        `Several shared items are named "${given}". The person has to change this one.`,
      )
    }
    if (!fitting && toldOnes[0]) {
      return invalid(`"${given}" is ${toldOnes[0].kind}, not ${kind}.`)
    }
    const known = fitting ?? named.find(fits)
    return { ...(known && { known }), name: given }
  }

  /** What the cards show: read from the project now, never from the chat */
  async views(projectId: ProjectId, ids: readonly string[]): Promise<ProposalView[]> {
    const bundle = await this.deps.bundleOf(projectId)
    const { proposals } = this.deps.state.of(projectId)
    const lang = this.deps.language()
    return ids.map((id): ProposalView => {
      const proposal = proposals.find((each) => each.id === id)
      if (!proposal || !bundle) return { id, state: 'unknown', items: [] }
      return {
        id,
        state: proposal.state,
        items: proposal.items.map((item) => {
          const known = item.id === undefined ? undefined : itemOf(bundle, item.id)
          return {
            ...(known && { sharedId: known.id }),
            name: known?.name ?? item.name,
            kind: item.kind,
            // once it was applied the current value is this one
            ...(known &&
              proposal.state !== 'applied' && { now: sayValue(known.kind, known, lang) }),
            to: sayValue(item.kind, item, lang),
            ...(item.from && { from: item.from }),
          }
        }),
      }
    })
  }

  /** The person's answer, once */
  async settle(
    projectId: ProjectId,
    id: string,
    answer: { accept: readonly number[] } | 'dismiss',
  ): Promise<BundleDone> {
    const proposal = this.deps.state.of(projectId).proposals.find((each) => each.id === id)
    if (proposal?.state !== 'open' || this.settling.has(id)) return { status: 'invalid' }
    if (answer === 'dismiss') {
      this.close(projectId, id, 'dismissed')
      return { status: 'ok' }
    }
    const accepted = new Set(answer.accept)
    const chosen = proposal.items.filter((_item, index) => accepted.has(index))
    if (chosen.length === 0 || chosen.length < accepted.size) return { status: 'invalid' }

    this.settling.add(id)
    try {
      const done = await this.deps.take(projectId, chosen)
      if (done.status === 'ok') this.close(projectId, id, 'applied')
      return done
    } finally {
      this.settling.delete(id)
    }
  }

  private close(projectId: ProjectId, id: string, state: 'applied' | 'dismissed'): void {
    this.deps.state.change(projectId, ({ proposals }) => {
      const proposal = proposals.find((each) => each.id === id)
      if (proposal) proposal.state = state
    })
  }
}
