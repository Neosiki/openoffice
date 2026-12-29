import type { PreviewDocument, PreviewPlace } from '@genoffice/project-store/bundle-api'

/**
 * Which places are ticked. What the person ticked or unticked is kept by what a
 * place is, not by its id: every reading of the documents mints new ids.
 */

export interface ShownPlace {
  /** the same for the same place in every preview */
  key: string
  place: PreviewPlace
  /** keys of the places that cannot be ticked together with this one */
  rivals: readonly string[]
}

export interface ShownDocument extends Omit<PreviewDocument, 'places'> {
  places: readonly ShownPlace[]
}

interface Choice {
  path: string
  ticked: boolean
  /** a tick was given to this new text only */
  now: string
}

export interface Ticking {
  choices: ReadonlyMap<string, Choice>
  /** places that lost their tick to a rival */
  released: ReadonlySet<string>
}

export const NO_TICKING: Ticking = { choices: new Map(), released: new Set() }

/** The documents of a preview with a lasting key for each place */
export function shownDocuments(documents: readonly PreviewDocument[]): ShownDocument[] {
  return documents.map((document) => {
    const seen = new Map<string, number>()
    const keys = new Map<string, string>()
    for (const { id, sharedId, where, before, was, after } of document.places) {
      const { area, slide, sheet, cell } = where
      const same = JSON.stringify([
        document.path,
        sharedId,
        [area, slide, sheet, cell],
        before,
        was,
        after,
      ])
      // the same sentence twice in a document: told apart by the order
      const count = seen.get(same) ?? 0
      seen.set(same, count + 1)
      keys.set(id, `${same}${count}`)
    }
    return {
      ...document,
      places: document.places.map((place) => ({
        key: keys.get(place.id)!,
        place,
        rivals: (place.rivals ?? []).flatMap((id) => keys.get(id) ?? []),
      })),
    }
  })
}

/** Refused documents have places to look at, not to tick */
export const isTickable = ({ refused }: Pick<ShownDocument, 'refused'>): boolean => !refused

/** The person's choices, and the sure places of every document without tracked changes */
export function ticksOf(
  documents: readonly ShownDocument[],
  { choices }: Ticking,
): ReadonlySet<string> {
  const ticks = new Set<string>()
  for (const document of documents.filter(isTickable)) {
    const add = ({ key, rivals }: ShownPlace): void => {
      if (!rivals.some((rival) => ticks.has(rival))) ticks.add(key)
    }
    const undecided: ShownPlace[] = []
    for (const shown of document.places) {
      const choice = choices.get(shown.key)
      if (choice?.ticked && choice.now === shown.place.now) add(shown)
      else if (choice?.ticked !== false) undecided.push(shown)
    }
    if (document.tracked) continue
    for (const shown of undecided) if (shown.place.tier === 'sure') add(shown)
  }
  return ticks
}

/** What the tick of a whole document puts in: its sure places, or all when none is sure */
function wholeOf({ places }: ShownDocument): readonly ShownPlace[] {
  const sure = places.filter(({ place }) => place.tier === 'sure')
  return sure.length > 0 ? sure : places
}

/** Nothing more of these can be ticked */
const isFull = (places: readonly ShownPlace[], ticks: ReadonlySet<string>): boolean =>
  places.every(({ key, rivals }) => ticks.has(key) || rivals.some((rival) => ticks.has(rival)))

/** How the tick of a document looks: every place in it is ticked, some are, or none is */
export function wholeState(
  { places }: ShownDocument,
  ticks: ReadonlySet<string>,
): 'all' | 'some' | 'none' {
  if (!places.some(({ key }) => ticks.has(key))) return 'none'
  return isFull(places, ticks) ? 'all' : 'some'
}

/** Ticks or unticks places of one document; a tick takes the ticks of its rivals away */
function decide(
  document: ShownDocument,
  last: Ticking,
  places: readonly ShownPlace[],
  ticked: boolean,
): Ticking {
  const before = ticksOf([document], last)
  const choices = new Map(last.choices)
  const released = new Set<string>()
  const choose = ({ key, place }: ShownPlace, to: boolean): void => {
    choices.set(key, { path: document.path, ticked: to, now: place.now })
  }
  for (const shown of places) {
    choose(shown, ticked)
    if (!ticked) continue
    for (const rival of document.places.filter(({ key }) => shown.rivals.includes(key))) {
      if (!before.has(rival.key)) continue
      choose(rival, false)
      released.add(rival.key)
    }
  }
  return { choices, released }
}

export function flipPlace(document: ShownDocument, last: Ticking, key: string): Ticking {
  const shown = document.places.find((each) => each.key === key)
  if (!shown) return last
  return decide(document, last, [shown], !ticksOf([document], last).has(key))
}

/** Ticks what is missing of what the document's tick puts in; when nothing is, takes all of it out */
export function flipDocument(document: ShownDocument, last: Ticking): Ticking {
  const ticks = ticksOf([document], last)
  if (isFull(wholeOf(document), ticks)) {
    return decide(document, last, document.places, false)
  }
  const taken = new Set(ticks)
  const missing = wholeOf(document).filter(({ key, rivals }) => {
    if (taken.has(key) || rivals.some((rival) => taken.has(rival))) return false
    taken.add(key)
    return true
  })
  return decide(document, last, missing, true)
}

/** Choices outlive an alignment only in the documents it could not change */
export function choicesOf(last: Ticking, paths: ReadonlySet<string>): Ticking {
  const choices = [...last.choices].filter(([, { path }]) => paths.has(path))
  return { choices: new Map(choices), released: new Set() }
}

/**
 * Sure places the person took the tick from. When the button is pressed main
 * leaves those of the items being aligned as they are from then on.
 */
export function leftOutOf(documents: readonly ShownDocument[], ticks: ReadonlySet<string>): number {
  // without a reason, `others` are items that become the same text here
  const itemsOf = ({ sharedId, others, reason }: PreviewPlace): string[] =>
    others && !reason ? [sharedId, ...others] : [sharedId]
  const own = documents.filter(isTickable)
  const items = new Set(
    own.flatMap(({ places }) =>
      places.flatMap(({ key, place }) => (ticks.has(key) ? itemsOf(place) : [])),
    ),
  )
  return own
    .filter(({ tracked }) => !tracked)
    .flatMap(({ places }) => places)
    .filter(
      ({ key, place, rivals }) =>
        place.tier === 'sure' &&
        !ticks.has(key) &&
        !rivals.some((rival) => ticks.has(rival)) &&
        itemsOf(place).some((id) => items.has(id)),
    ).length
}
