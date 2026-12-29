import type { ProjectId } from '@genoffice/project-store'
import type {
  AlignPreview,
  DocumentRefusal,
  LeftPlace,
  PreviewDocument,
  PreviewPlace,
  SharedCellRef,
  StoredBundle,
  StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import type { BundleDocument, DocumentLook, LookFor, LookPlace } from './types'

/**
 * What the person sees before anything is written: the places that hold an old value, one
 * document after the other, each with an id that means something in this preview only. What
 * an id stands for stays here, so a window can name a place and never describe one.
 */

export const PREVIEWS_REMEMBERED = 5
const NEAR_SHOWN = 5

/** A document of the preview as the caller found it */
export interface PreviewSource {
  document: BundleDocument
  /** Null when it could not be read; `refused` says why */
  look: DocumentLook | null
  /** Why it cannot be written now. With a look, its places are shown all the same */
  refused?: DocumentRefusal
  open: boolean
}

export interface PreviewInput {
  sources: readonly PreviewSource[]
  /** The shared content the looks were made with */
  shared: readonly StoredSharedItem[]
  /** Reference documents that hold an old value */
  references: number
  /** Shows the places of these items only */
  only?: readonly string[]
}

export interface RememberedDocument {
  document: BundleDocument
  look: DocumentLook
  refused?: DocumentRefusal
  /** The places that were shown, by id */
  shown: ReadonlyMap<string, LookPlace>
  /** Set once an alignment of this preview wrote the document */
  written?: WrittenParagraphs
}

/** Which paragraphs of a look read differently since it was written */
export interface WrittenParagraphs {
  units: ReadonlySet<string>
  /** Paragraph hash before → after; two equal paragraphs may have become different ones */
  moved: ReadonlyMap<string, readonly string[]>
}

export interface RememberedPreview {
  shared: ReadonlyMap<string, StoredSharedItem>
  references: number
  /** In the order they were shown */
  documents: RememberedDocument[]
}

/** What to look for in one document of the project */
export function lookForOf(bundle: StoredBundle, relPath: string): LookFor {
  const isHere = (ref: SharedCellRef | undefined): ref is SharedCellRef => ref?.path === relPath
  return {
    shared: bundle.shared,
    kept: bundle.kept.filter(({ path }) => path === relPath),
    linked: bundle.shared.flatMap(({ from }) =>
      isHere(from) ? [{ sheet: from.sheet, cell: from.cell }] : [],
    ),
  }
}

/** The part of a document that one change of a place rewrites */
export function unitOf({ edit }: LookPlace): string | null {
  if (!edit) return null
  return 'text' in edit ? edit.text.unitId : edit.typed.unitId
}

/** The items a place stands for: two when both become the same text there */
export function itemsOf({ sharedId, others, reason }: LookPlace): string[] {
  return others && !reason ? [sharedId, ...others] : [sharedId]
}

/** An old value the person has not decided to leave */
export const isOpen = (place: LookPlace): boolean => !place.current && !place.kept

/** Whether both changes cannot be made: they rewrite the same characters, or the same value */
function exclude(a: LookPlace, b: LookPlace): boolean {
  if (!a.edit || !b.edit) return false
  if ('text' in a.edit && 'text' in b.edit) {
    return a.edit.text.start < b.edit.text.end && b.edit.text.start < a.edit.text.end
  }
  if ('typed' in a.edit && 'typed' in b.edit) {
    const [one, other] = [a.edit.typed, b.edit.typed]
    // a cell with a date and a time in it takes a new one of each
    return (['date', 'time', 'number'] as const).some(
      (part) => one[part] !== undefined && other[part] !== undefined,
    )
  }
  return true
}

/** For each place, those that cannot be written together with it */
export function rivalsAmong(places: readonly LookPlace[]): Map<LookPlace, LookPlace[]> {
  const units = new Map<string, LookPlace[]>()
  for (const place of places) {
    const unit = unitOf(place)
    if (unit === null) continue
    const same = units.get(unit)
    if (same) same.push(place)
    else units.set(unit, [place])
  }
  const rivals = new Map<LookPlace, LookPlace[]>()
  const add = (place: LookPlace, rival: LookPlace) =>
    rivals.set(place, [...(rivals.get(place) ?? []), rival])
  const startOf = ({ edit }: LookPlace) => (edit && 'text' in edit ? edit.text.start : 0)
  const endOf = ({ edit }: LookPlace) => (edit && 'text' in edit ? edit.text.end : Infinity)
  for (const same of units.values()) {
    if (same.length < 2) continue
    const inOrder = [...same].sort((a, b) => startOf(a) - startOf(b))
    for (const [i, place] of inOrder.entries()) {
      for (let j = i + 1; j < inOrder.length && startOf(inOrder[j]!) < endOf(place); j++) {
        if (!exclude(place, inOrder[j]!)) continue
        add(place, inOrder[j]!)
        add(inOrder[j]!, place)
      }
    }
  }
  return rivals
}

/** Old short forms that have nothing to become yet, one per item */
function missingShorts(
  shared: ReadonlyMap<string, StoredSharedItem>,
  places: readonly LookPlace[],
): AlignPreview['askShort'] {
  const asked = new Map<string, string>()
  for (const { sharedId, held, reason } of places) {
    if (reason !== 'no-short' || asked.has(sharedId)) continue
    const item = shared.get(sharedId)
    if (!item || item.short) continue
    const short = (
      item.was.find((old) => old.short && old.value === held) ?? item.was.find((old) => old.short)
    )?.short
    if (short) asked.set(sharedId, short)
  }
  return [...asked].map(([sharedId, short]) => ({ sharedId, short }))
}

export class PreviewStore {
  private readonly made = new Map<ProjectId, Map<string, RememberedPreview>>()

  constructor(private readonly newId: () => string) {}

  make(projectId: ProjectId, input: PreviewInput): AlignPreview {
    const only = input.only && new Set(input.only)
    const isAsked = (ids: readonly string[]) => !only || ids.some((id) => only.has(id))
    const shared = new Map(input.shared.map((item) => [item.id, item]))

    const documents: PreviewDocument[] = []
    const remembered: RememberedDocument[] = []
    const unread: AlignPreview['unread'] = []
    const open: LookPlace[] = []
    for (const { document, look, refused, open: isShown } of input.sources) {
      const path = document.relPath
      if (!look) {
        unread.push({ path, why: refused ?? 'damaged' })
        continue
      }
      const old = look.places.filter((place) => !place.current && isAsked(itemsOf(place)))
      const places = old.filter((place) => isOpen(place) && !place.manual)
      const manual = old.filter((place) => isOpen(place) && place.manual)
      const near = look.near.filter(({ sharedId }) => isAsked([sharedId]))
      const kept = old.length - places.length - manual.length
      open.push(...places)
      const ids = new Map(places.map((place) => [place, this.newId()]))
      remembered.push({
        document,
        look,
        ...(refused ? { refused } : {}),
        shown: new Map(places.map((place) => [ids.get(place)!, place])),
      })
      if (places.length + manual.length + near.length + kept === 0) continue
      const rivals = rivalsAmong(places)
      documents.push({
        path,
        name: path.slice(path.lastIndexOf('/') + 1),
        open: isShown,
        tracked: look.tracked,
        ...(refused ? { refused } : {}),
        places: places.map((place) =>
          shownPlace(
            place,
            ids.get(place)!,
            rivals.get(place)?.map((rival) => ids.get(rival)!),
          ),
        ),
        near: { shown: near.slice(0, NEAR_SHOWN), more: Math.max(0, near.length - NEAR_SHOWN) },
        manual: manual.map((place) => ({ ...leftPlace(place), why: place.manual! })),
        kept,
      })
    }

    const previewId = this.newId()
    this.remember(projectId, previewId, {
      shared,
      references: input.references,
      documents: remembered,
    })
    return {
      status: 'ok',
      previewId,
      askShort: missingShorts(shared, open),
      documents,
      references: input.references,
      unread,
    }
  }

  get(projectId: ProjectId, previewId: string): RememberedPreview | null {
    return this.made.get(projectId)?.get(previewId) ?? null
  }

  forget(projectId: ProjectId): void {
    this.made.delete(projectId)
  }

  private remember(projectId: ProjectId, previewId: string, preview: RememberedPreview): void {
    const own = this.made.get(projectId) ?? new Map<string, RememberedPreview>()
    this.made.set(projectId, own)
    own.set(previewId, preview)
    while (own.size > PREVIEWS_REMEMBERED) own.delete(own.keys().next().value!)
  }
}

function shownPlace(place: LookPlace, id: string, rivals: string[] | undefined): PreviewPlace {
  const { sharedId, where, before, was, now, after, tier, reason, others } = place
  return {
    id,
    sharedId,
    where,
    before,
    was,
    now,
    after,
    tier,
    ...(reason ? { reason } : {}),
    ...(others ? { others } : {}),
    ...(rivals ? { rivals } : {}),
  }
}

/** The place as text, without a reason: what an alignment left is an ordinary place */
export function leftPlace({ sharedId, where, before, was, after }: LookPlace): LeftPlace {
  return { sharedId, where, before, was, after }
}
