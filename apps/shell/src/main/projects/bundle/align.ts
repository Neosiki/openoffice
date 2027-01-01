import type { ProjectId } from '@genoffice/project-store'
import type {
  AlignedDocument,
  AlignResult,
  BundleDone,
  DocumentRefusal,
  StoredBundle,
  StoredKeptPlace,
  StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import { samePath } from '../paths'
import type { AlignerDeps } from './aligner'
import type { StoredRun } from './copy-records'
import type { CopyStore } from './copies'
import { whyNotIn, type DocumentWriter } from './document-write'
import { bundlePath, type BundleChange } from './file'
import type { AlignMarks } from './marks'
import {
  isOpen,
  itemsOf,
  lookForOf,
  leftPlace,
  rivalsAmong,
  unitOf,
  type PreviewStore,
  type RememberedDocument,
  type RememberedPreview,
  type WrittenParagraphs,
} from './preview'
import { standing, type StandingAsk } from './standing'
import type { BundleDocument, DocumentLook, LookPlace, RewriteResult } from './types'

/**
 * Writes the places the person ticked, one document after the other, each on its own: one
 * that cannot be written does not stop the others, and says why.
 */

export interface AlignParts {
  copies: CopyStore
  writer: DocumentWriter
  marks: AlignMarks
  previews: PreviewStore
}

/** One press of the button */
interface Press {
  projectId: ProjectId
  root: string
  /** The shared content as it is now */
  shared: readonly StoredSharedItem[]
  /** The items of the ticked places */
  items: ReadonlySet<string>
}

type Rewritten = Extract<RewriteResult, { status: 'ok' }>
type Written = { made: Rewritten; run: StoredRun } | { why: DocumentRefusal }
type Left = AlignedDocument['left']

const askOf = ({ projectId, root }: Press, document: BundleDocument): StandingAsk => ({
  projectId,
  root,
  document,
  needsRole: true,
})

const NOTHING_LEFT: Left = { old: [], check: 0, manual: 0, near: 0 }

/** The items as this preview showed them, which is what the ticked places would become */
function areAsShown(
  ids: Iterable<string>,
  shown: ReadonlyMap<string, StoredSharedItem>,
  now: StoredBundle,
): boolean {
  return [...ids].every((id) => {
    const [was, is] = [shown.get(id), now.shared.find((item) => item.id === id)]
    if (!was || !is) return false
    return was.value === is.value && was.currency === is.currency && was.short === is.short
  })
}

function paragraphsOf(ticked: ReadonlySet<LookPlace>, { moved }: Rewritten): WrittenParagraphs {
  const byHash = new Map<string, string[]>()
  for (const { from, to } of moved) byHash.set(from, [...(byHash.get(from) ?? []), to])
  const units = new Set<string>()
  for (const place of ticked) {
    const unit = unitOf(place)
    if (unit !== null) units.add(unit)
  }
  return { units, moved: byHash }
}

/** The hash its paragraph has now. Of equal paragraphs only some may have been written */
function hashesNow(place: LookPlace, written: WrittenParagraphs | undefined): readonly string[] {
  const moved = written?.moved.get(place.text)
  if (!written || !moved) return [place.text]
  const unit = unitOf(place)
  if (unit === null) return [place.text, ...moved]
  return written.units.has(unit) ? moved : [place.text]
}

const keyOf = ({ path, id, value, text }: StoredKeptPlace): string =>
  JSON.stringify([path, id, value, text])

/** Each once; a later one wins, because it knows the shared value of now */
function uniqueKept(kept: readonly StoredKeptPlace[]): StoredKeptPlace[] {
  return [...new Map(kept.map((entry) => [keyOf(entry), entry])).values()]
}

function keptPlaces(
  document: RememberedDocument,
  places: readonly LookPlace[],
  bundle: StoredBundle,
): StoredKeptPlace[] {
  return places.flatMap((place) => {
    const item = bundle.shared.find(({ id }) => id === place.sharedId)
    if (!item) return []
    const entry = {
      path: document.document.relPath,
      id: item.id,
      value: place.held,
      against: item.value,
    }
    return hashesNow(place, document.written).map((text) => ({ ...entry, text }))
  })
}

/** Existing kept places go with their paragraph when the app changed something else in it */
function followed(
  kept: readonly StoredKeptPlace[],
  { document, look, written }: RememberedDocument,
  ticked: ReadonlySet<LookPlace>,
  platform: NodeJS.Platform,
): StoredKeptPlace[] {
  if (!written) return [...kept]
  return kept.flatMap((entry) => {
    const moved = written.moved.get(entry.text)
    if (!moved || !samePath(entry.path, document.relPath, platform)) return [entry]
    const same = look.places.filter(
      ({ sharedId, held, text }) =>
        sharedId === entry.id && held === entry.value && text === entry.text,
    )
    const left = same.filter((place) => !ticked.has(place))
    // nothing of it is left in the document, but taking the alignment back brings it back
    if (same.length > 0 && left.length === 0) return [entry]
    const texts = left.length > 0 ? left.flatMap((place) => hashesNow(place, written)) : moved
    return [...new Set(texts)].map((text) => ({ ...entry, text }))
  })
}

function leftIn(look: DocumentLook, isDone: (place: LookPlace) => boolean = () => false): Left {
  const open = look.places.filter((place) => isOpen(place) && !isDone(place))
  const changeable = open.filter(({ manual }) => !manual)
  return {
    old: changeable.filter(({ tier }) => tier === 'sure').map(leftPlace),
    check: changeable.filter(({ tier }) => tier === 'check').length,
    manual: open.length - changeable.length,
    near: look.near.length,
  }
}

export class Alignment {
  private readonly running = new Set<ProjectId>()

  constructor(
    private readonly deps: AlignerDeps,
    private readonly parts: AlignParts,
  ) {}

  async apply(
    projectId: ProjectId,
    previewId: string,
    placeIds: readonly string[],
  ): Promise<AlignResult> {
    if (this.running.has(projectId)) return { status: 'busy' }
    this.running.add(projectId)
    try {
      return await this.run(projectId, previewId, placeIds)
    } finally {
      this.running.delete(projectId)
    }
  }

  private async run(
    projectId: ProjectId,
    previewId: string,
    placeIds: readonly string[],
  ): Promise<AlignResult> {
    const root = this.rootOf(projectId)
    if (root === undefined) return { status: 'missing' }
    const preview = this.parts.previews.get(projectId, previewId)
    if (!preview) return { status: 'stale' }
    const ticked = tickedPlaces(preview, placeIds)
    if (!ticked) return { status: 'invalid' }

    const items = new Set([...ticked.values()].flatMap((places) => [...places].flatMap(itemsOf)))
    const bundle = await this.deps.readBundle(projectId)
    if (!bundle) return { status: 'missing' }
    // the new text the person saw is not the shared content any more
    if (!areAsShown(items, preview.shared, bundle)) return { status: 'stale' }

    const press: Press = { projectId, root, shared: bundle.shared, items }
    const documents: AlignedDocument[] = []
    let kept = 0
    for (const document of preview.documents) {
      const own = ticked.get(document)
      if (own) {
        const aligned = await this.parts.writer.inTurn(document.document.path, () =>
          this.alignDocument(press, document, own),
        )
        documents.push(aligned.result)
        kept += aligned.kept
      } else if (!document.refused && !document.written) {
        kept += await this.remember(press, document, new Set())
      }
    }
    return { status: 'ok', documents, kept, references: preview.references }
  }

  /** One turn of the document */
  private async alignDocument(
    press: Press,
    remembered: RememberedDocument,
    ticked: ReadonlySet<LookPlace>,
  ): Promise<{ result: AlignedDocument; kept: number }> {
    const { document } = remembered
    const path = document.relPath
    const refused = (why: DocumentRefusal, left = NOTHING_LEFT) => ({
      result: { path, changed: 0, refused: why, left },
      kept: 0,
    })

    let written: Written
    try {
      written = await this.parts.writer.locked(document.path, () =>
        this.writeDocument(press, remembered, ticked),
      )
    } catch (error) {
      // only what comes before the write rejects
      this.deps.log('[bundle] a document could not be aligned', error)
      written = { why: 'write-failed' }
    }
    if ('why' in written) return refused(written.why)

    const { made, run } = written
    const { copies, marks, writer } = this.parts
    const { projectId } = press
    const became = await writer.settle(askOf(press, document), {
      hash: made.afterHash,
      before: made.before,
      isAligning: true,
    })
    // the text of a save is from before: nothing of this run is in the document
    await (became.status === 'in' ? copies.finish(projectId, run) : copies.drop(projectId, run))
    marks.changed(document.path)
    if (became.status !== 'in') {
      return refused(whyNotIn(became), (await this.lookAgain(press, remembered)) ?? NOTHING_LEFT)
    }
    remembered.written = paragraphsOf(ticked, made)
    const kept = await this.remember(press, remembered, ticked)
    const left =
      (await this.lookAgain(press, remembered)) ??
      // it cannot be read right now; what was not ticked is still there
      leftIn(remembered.look, (place) => ticked.has(place))
    return {
      result: {
        path,
        changed: made.changed.length,
        ...(became.stuck ? { reopen: 'stuck' as const } : {}),
        left,
      },
      kept,
    }
  }

  /**
   * Inside the document's write lock. Rejects only while the document is still untouched. The
   * record of a run that was written is finished by the caller
   */
  private async writeDocument(
    press: Press,
    { document, look }: RememberedDocument,
    ticked: ReadonlySet<LookPlace>,
  ): Promise<Written> {
    const { copies, writer, marks } = this.parts
    const { projectId, root, shared } = press
    const ask = askOf(press, document)
    const why = await standing(this.deps, ask)
    if (why) return { why }

    const made = await this.deps.reader.rewrite(document, { hash: look.hash, places: [...ticked] })
    if (made.status === 'refused') return { why: made.why }
    if (made.status !== 'ok') {
      if (made.status === 'check-failed') {
        this.deps.log(`[bundle] a changed document did not pass its check: ${made.why}`)
      }
      return { why: made.status }
    }

    // a record that a crash left open is about the document as it still is
    if (await copies.isUnsettled(projectId, document.relPath)) {
      await marks.recordsOf(projectId, root, document.relPath)
    }
    const names = new Set([...ticked].flatMap(itemsOf))
    const run = await copies.begin(projectId, {
      path: document.relPath,
      before: made.before,
      beforeHash: look.hash,
      afterHash: made.afterHash,
      shared: shared.filter(({ id }) => names.has(id)).map(({ id, name }) => ({ id, name })),
      places: made.changed,
      moved: made.moved,
    })
    if (!run) return { why: 'no-copy' }
    const next = { bytes: made.after, hash: made.afterHash }
    const replaced = await writer.replace(ask, look.hash, next, true)
    if (!replaced.written) {
      if (replaced.untouched) await copies.drop(projectId, run)
      else copies.leave(run)
      return { why: replaced.why }
    }
    return { made, run }
  }

  /**
   * After a document was aligned or shown: the sure places of the ticked items that the
   * person had taken the tick from are left as they are from now on. Resolves to their number.
   */
  private async remember(
    { projectId, items }: Press,
    document: RememberedDocument,
    ticked: ReadonlySet<LookPlace>,
  ): Promise<number> {
    const rivals = rivalsAmong([...document.shown.values()])
    const left = document.look.tracked
      ? []
      : [...document.shown.values()].filter(
          (place) =>
            place.tier === 'sure' &&
            !ticked.has(place) &&
            itemsOf(place).some((id) => items.has(id)) &&
            !rivals.get(place)?.some((rival) => ticked.has(rival)),
        )
    if (left.length === 0 && !document.written) return 0
    const isGone = await this.goneIn(projectId, [document])
    const done = await this.changeKept(projectId, (bundle) => {
      const kept = bundle.kept.filter((entry) => !isGone(entry))
      return [
        ...followed(kept, document, ticked, this.deps.platform),
        ...keptPlaces(document, left, bundle),
      ]
    })
    return done.status === 'ok' ? left.length : 0
  }

  async keep(
    projectId: ProjectId,
    previewId: string,
    placeIds: readonly string[],
  ): Promise<BundleDone> {
    const preview = this.parts.previews.get(projectId, previewId)
    if (!preview) return { status: 'invalid' }
    const places = placesOf(preview, placeIds)
    if (!places) return { status: 'invalid' }
    const bundle = await this.deps.readBundle(projectId)
    if (!bundle) return { status: 'missing' }
    const items = new Set([...places.values()].flatMap((own) => [...own].map((p) => p.sharedId)))
    if (!areAsShown(items, preview.shared, bundle)) return { status: 'invalid' }
    const isGone = await this.goneIn(projectId, [...places.keys()])
    return this.changeKept(projectId, (now) => [
      ...now.kept.filter((entry) => !isGone(entry)),
      ...[...places].flatMap(([document, own]) => keptPlaces(document, [...own], now)),
    ])
  }

  /**
   * Which kept places are of no use any more: those of a document that was just read, whose
   * paragraph it does not have and nothing can bring back. They would fill the list up. Of a
   * document that was not read nothing is known: it may be on another PC still.
   */
  private async goneIn(
    projectId: ProjectId,
    documents: readonly RememberedDocument[],
  ): Promise<(entry: StoredKeptPlace) => boolean> {
    const gone = new Map<string, Set<string>>()
    try {
      for (const { document, look } of documents) {
        if (look.keptGone.length === 0) continue
        const back = await this.parts.copies.mayComeBack(projectId, document.relPath)
        gone.set(document.relPath, new Set(look.keptGone.filter((text) => !back.has(text))))
      }
    } catch (error) {
      this.deps.log('[bundle] the records of a project could not be read', error)
      return () => false
    }
    return ({ path, text }) => gone.get(path)?.has(text) ?? false
  }

  /** Without a document or an item named: all of them */
  async forgetKept(
    projectId: ProjectId,
    { shared, path }: { shared?: string; path?: string },
  ): Promise<BundleDone> {
    const relPath = path === undefined ? undefined : bundlePath(path)
    if (relPath === null) return { status: 'invalid' }
    return this.changeKept(projectId, ({ kept }) =>
      kept.filter(
        (entry) =>
          (shared !== undefined && entry.id !== shared) ||
          (relPath !== undefined && !samePath(entry.path, relPath, this.deps.platform)),
      ),
    )
  }

  private async changeKept(
    projectId: ProjectId,
    change: (bundle: StoredBundle) => StoredKeptPlace[],
  ): Promise<BundleDone> {
    const changed: BundleChange = (bundle) => {
      const kept = uniqueKept(change(bundle))
      const isSame =
        kept.length === bundle.kept.length && kept.every((entry, i) => entry === bundle.kept[i])
      return isSame ? null : { ...bundle, kept }
    }
    try {
      const { status } = await this.deps.updateBundle(projectId, changed)
      if (status !== 'ok') this.deps.log(`[bundle] kept places were not remembered: ${status}`)
      return { status }
    } catch (error) {
      this.deps.log('[bundle] kept places were not remembered', error)
      return { status: 'unwritable' }
    }
  }

  /** What the written file still holds, read from the disk; null when it cannot be read */
  private async lookAgain(
    { projectId }: Press,
    { document }: RememberedDocument,
  ): Promise<Left | null> {
    try {
      const bundle = await this.deps.readBundle(projectId)
      if (!bundle) return null
      const found = await this.deps.reader.look(document, lookForOf(bundle, document.relPath))
      return found.status === 'ok' ? leftIn(found.look) : null
    } catch (error) {
      this.deps.log('[bundle] a written document could not be read again', error)
      return null
    }
  }

  private rootOf(projectId: ProjectId): string | undefined {
    return this.deps.projects().find(({ id }) => id === projectId)?.root
  }
}

type PlacesByDocument = Map<RememberedDocument, Set<LookPlace>>

/** What the ids stand for; null when one stands for nothing in this preview, or none was given */
function placesOf(
  preview: RememberedPreview,
  placeIds: readonly string[],
): PlacesByDocument | null {
  const found: PlacesByDocument = new Map()
  for (const id of placeIds) {
    const document = preview.documents.find(({ shown }) => shown.has(id))
    if (!document) return null
    const own = found.get(document) ?? new Set()
    found.set(document, own.add(document.shown.get(id)!))
  }
  return found.size > 0 ? found : null
}

/** `placesOf`, and null too when two of the places exclude each other */
function tickedPlaces(
  preview: RememberedPreview,
  placeIds: readonly string[],
): PlacesByDocument | null {
  const ticked = placesOf(preview, placeIds)
  if (!ticked) return null
  for (const places of ticked.values()) if (rivalsAmong([...places]).size > 0) return null
  return ticked
}
