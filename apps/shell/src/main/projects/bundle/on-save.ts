/**
 * Notices that a person changed a shared value by hand in one document of a project, and asks
 * what that means for the others (decision 0287).
 *
 * What a document held is known from when it was opened, and stays in memory only. A save of
 * the person's is judged at once. The app's own saves are judged together once the person
 * turns to something else: until then a date may be typed half. What the service writes
 * itself is never a change of the person's.
 *
 * Whatever is not answered (the line is closed, its tab is closed, the document is in a window
 * of its own) stays in the project's tab as "written differently".
 */
import type { ProjectId } from '@genoffice/project-store'
import type { StoredBundle, StoredSharedItem } from '@genoffice/project-store/bundle-api'
import type { SaveNotice, SaveNoticeAnswer } from '../../../shared/save-notice-api'
import { canonicalPath, comparablePath, isInsideFolder } from '../paths'
import type { HeldText, NamedValue, OwnValue } from './changed-values'
import { extOf, nameIn, type BundleGuide } from './documents'
import { ALIGNABLE_EXTS } from './files'
import { itemsOf, lookForOf } from './preview'
import type { Found } from './project-reading'
import type { BundleService } from './service'
import { itemOf } from './shared-items'
import type { DiffersState } from './state'
import type { BundleDocument, BundleReader } from './types'
import { sameValue } from './values'

/** A document some editor of the app has open */
export interface ShownDocument {
  path: string
  /** Null: it is in a window of its own */
  tabId: string | null
  /** The tab the person works in */
  isInFront: boolean
  /** False for a tab without an editor: it was not shown since the app started */
  isLoaded: boolean
}

export interface DocumentSave {
  path: string
  /** The tab whose editor wrote it; null for a window of its own or an editor that is gone */
  tabId: string | null
  /** The app saved by itself */
  auto: boolean
}

export interface OnSaveDeps {
  platform: NodeJS.Platform
  service: Pick<
    BundleService,
    | 'read'
    | 'roles'
    | 'state'
    | 'settleDiffers'
    | 'openDocument'
    | 'openWorkspace'
    | 'projectChanged'
  >
  reader: Pick<BundleReader, 'compare'>
  guide: Pick<BundleGuide, 'readBundle' | 'getProject'>
  /** `notices` answers something else than before */
  changed(): void
  /** Never gets text of a document */
  log(message: string, error?: unknown): void
}

/** A value of a notice, with every paragraph that says it */
interface ChangedItem {
  item: StoredSharedItem
  /** The first is what the shared value becomes */
  own: OwnValue[]
  /** Its cell says something else */
  isLinked: boolean
}

interface OpenNotice {
  tabId: string
  projectId: ProjectId
  relPath: string
  items: ChangedItem[]
  view: SaveNotice
}

/** The project a document is judged in */
interface Home {
  id: ProjectId
  bundle: StoredBundle
  document: BundleDocument
}

interface OpenDocument {
  /** Canonical */
  path: string
  tabs: Set<string>
  /** It is in a window of its own */
  isApart: boolean
  isInFront: boolean
  /** The tab of the last save */
  savedIn: string | null
  /** The app saved it since it was last judged */
  isUnjudged: boolean
  /** What it held, and in which project */
  held: { text: HeldText; projectId: ProjectId } | null
  /** The project and the shared content of the last look, whatever came of it */
  asked: string | null
  notice: OpenNotice | null
  /** `forget`: what was held before does not count, whoever wrote what there is now */
  next: 'compare' | 'forget' | null
  running: Promise<void> | null
  /** Set once no editor shows it: a last save may still be on its way */
  gone: ReturnType<typeof setTimeout> | null
}

const GONE_KEPT_MS = 10_000

/** The file may be there, or free, at the next save */
const PASSING: ReadonlySet<string> = new Set(['locked', 'gone', 'cloud-only'])

const askedOf = ({ id, bundle, document }: Home): string => {
  const { shared, linked } = lookForOf(bundle, document.relPath)
  return JSON.stringify([id, shared, linked])
}

/** Only what a comparison needs goes to the worker */
const named = ({ id, name, kind, value, currency, short, was }: StoredSharedItem): NamedValue => ({
  id,
  name,
  kind,
  value,
  ...(currency !== undefined && { currency }),
  ...(short !== undefined && { short }),
  was,
})

const isSameOwn = (a: OwnValue, b: OwnValue) =>
  a.id === b.id && a.value === b.value && a.currency === b.currency && a.text === b.text

/** The values of one item, the one most paragraphs say first; the last written wins a draw */
function mostSaid(own: readonly OwnValue[]): OwnValue[] {
  const count = ({ value, currency }: OwnValue) =>
    own.filter((each) => each.value === value && each.currency === currency).length
  return [...own].reverse().sort((a, b) => count(b) - count(a))
}

export class OnSave {
  private readonly documents = new Map<string, OpenDocument>()
  private lastNumber = 0
  private isClosed = false

  constructor(private readonly deps: OnSaveDeps) {}

  // ────────────────────────── what happens in the app ──────────────────────────

  /** Everything that is open now: after a tab or window opened, closed or came to the front */
  shown(all: readonly ShownDocument[]): void {
    const now = new Map<string, ShownDocument[]>()
    for (const one of all) {
      if (!ALIGNABLE_EXTS.has(extOf(one.path.replaceAll('\\', '/')))) continue
      const key = this.keyOf(one.path)
      now.set(key, [...(now.get(key) ?? []), one])
    }
    for (const [key, document] of this.documents) {
      if (!now.has(key) && !document.gone) this.left(key, document)
    }
    const paths = new Set(all.map(({ path }) => path))
    for (const [path, key] of this.keys) {
      if (!paths.has(path) && !this.documents.has(key)) this.keys.delete(path)
    }
    for (const [key, shown] of now) {
      const known = this.documents.get(key)
      const isOpen = shown.some(({ isLoaded }) => isLoaded)
      if (!known && !isOpen) continue
      const document = known ?? this.opened(key, shown[0]!.path)
      if (document.gone) {
        clearTimeout(document.gone)
        document.gone = null
        this.work(document, 'compare')
      }
      document.tabs = new Set(shown.flatMap(({ tabId }) => tabId ?? []))
      document.isApart = shown.some(({ tabId }) => tabId === null)
      const wasInFront = document.isInFront
      document.isInFront = document.isApart || shown.some(({ isInFront }) => isInFront)
      this.dropWithoutTab(document)
      if (wasInFront && !document.isInFront) this.judge(document)
    }
  }

  /** An editor wrote the document to its file */
  written({ path, tabId, auto }: DocumentSave): void {
    const document = this.documentAt(path)
    if (!document) return
    document.savedIn = tabId
    document.isUnjudged = true
    if (!auto || !document.isInFront) this.judge(document)
  }

  /** The app itself changed the document: aligned it, or took that back */
  writtenByApp(path: string): void {
    const document = this.documentAt(path)
    if (!document) return
    document.isUnjudged = false
    this.work(document, 'forget')
  }

  /** A document or a folder has another path; the open tabs are told after this */
  moved(oldPath: string, newPath: string): void {
    const { platform, service } = this.deps
    const [from, to] = [canonicalPath(oldPath), canonicalPath(newPath)]
    for (const [key, document] of [...this.documents]) {
      if (!isInsideFolder(document.path, from, platform)) continue
      document.path = to + document.path.slice(from.length)
      this.documents.delete(key)
      this.forgetKey(key)
      this.documents.set(this.keyOf(document.path), document)
      const { notice } = document
      const home = service.roles.holdersOf(document.path).find(({ id }) => id === notice?.projectId)
      if (notice && home) notice.relPath = home.relPath
    }
  }

  /** The shared content of a project, or which documents belong to it, may be another now */
  async projectChanged(projectId: ProjectId): Promise<void> {
    for (const document of this.documents.values()) {
      // what is about to be judged is compared with what there was
      if (document.gone || document.isUnjudged || document.running) continue
      const isConcerned =
        document.held?.projectId === projectId ||
        this.deps.service.roles.holdersOf(document.path).some(({ id }) => id === projectId)
      if (!isConcerned) continue
      const home = await this.homeOf(document)
      const isSame = document.asked === (home && askedOf(home))
      if (!isSame && !document.isUnjudged) this.work(document, 'forget')
    }
  }

  // ────────────────────────── the notices ──────────────────────────

  notices(): { tabId: string; notice: SaveNotice }[] {
    return [...this.documents.values()].flatMap(({ notice }) =>
      notice ? [{ tabId: notice.tabId, notice: notice.view }] : [],
    )
  }

  /** What the person answered. False when there is no such line, or it did not offer that */
  async answer(number: number, answer: SaveNoticeAnswer): Promise<boolean> {
    const document = [...this.documents.values()].find(
      ({ notice }) => notice?.view.number === number,
    )
    const notice = document?.notice
    const isOffered = notice?.view.link ? answer !== 'align' : answer !== 'open'
    const isOfAi = answer === 'stop' || answer === 'check'
    if (!document || !notice || !isOffered || isOfAi) return false
    // a second press finds nothing any more
    this.setNotice(document, null)
    const { projectId, relPath } = notice
    const { service } = this.deps
    if (answer === 'close') this.leaveOpen(notice)
    if (answer === 'keep') await this.settle(notice, 'keep')
    if (answer === 'align') {
      const isDone = await this.settle(notice, 'align')
      service.openWorkspace(projectId, isDone ? 'align' : 'documents')
    }
    if (answer === 'open') {
      this.leaveOpen(notice)
      const path = notice.items[0]!.item.from?.path ?? relPath
      await service.openDocument(projectId, path)
    }
    return true
  }

  private async settle(notice: OpenNotice, answer: 'align' | 'keep'): Promise<boolean> {
    const all = this.entriesOf(notice)
    const first = notice.items.map(({ own }) => own[0]!)
    const isAsked = (entry: DiffersState) =>
      answer === 'keep' ||
      first.some(({ id, value, currency }) => {
        return entry.id === id && entry.value === value && entry.currency === currency
      })
    let isDone = false
    try {
      const { status } = await this.deps.service.settleDiffers(
        notice.projectId,
        all.filter(isAsked),
        answer,
      )
      isDone = status === 'ok'
    } catch (error) {
      this.deps.log('[bundle] what a document says differently could not be settled', error)
    }
    // the project's tab still asks for what could not be done, and says why
    const left = isDone ? all.filter((entry) => !isAsked(entry)) : all
    this.differs(notice.projectId, left)
    return isDone
  }

  private entriesOf({ relPath, items }: OpenNotice): DiffersState[] {
    return items.flatMap(({ own }) => own.map((one) => ({ path: relPath, ...one })))
  }

  /** Nobody decided: the project's tab says so from now on */
  private leaveOpen(notice: OpenNotice): void {
    this.differs(notice.projectId, this.entriesOf(notice))
  }

  private differs(projectId: ProjectId, entries: readonly DiffersState[]): void {
    if (entries.length === 0) return
    const { service } = this.deps
    service.state.change(projectId, (state) => {
      const isAnew = (known: DiffersState) =>
        entries.some(({ path, id, text }) => {
          return path === known.path && id === known.id && text === known.text
        })
      state.differs = [...state.differs.filter((known) => !isAnew(known)), ...entries]
    })
    if (!this.isClosed) service.projectChanged(projectId)
  }

  private setNotice(document: OpenDocument, notice: OpenNotice | null): void {
    if (document.notice === notice) return
    document.notice = notice
    this.deps.changed()
  }

  // ────────────────────────── opening and leaving ──────────────────────────

  /** Of the open documents, by the path a tab has */
  private readonly keys = new Map<string, string>()

  private keyFor(path: string): string {
    return this.keys.get(path) ?? comparablePath(canonicalPath(path), this.deps.platform)
  }

  /** Asked for every open document at every change of the tabs: the disk is asked once */
  private keyOf(path: string): string {
    const key = this.keyFor(path)
    this.keys.set(path, key)
    return key
  }

  /** Every save asks, also of a document nobody has open: its path is not remembered */
  private documentAt(path: string): OpenDocument | undefined {
    return this.documents.get(this.keyFor(path))
  }

  private forgetKey(key: string): void {
    for (const [path, each] of this.keys) if (each === key) this.keys.delete(path)
  }

  private opened(key: string, path: string): OpenDocument {
    const document: OpenDocument = {
      path: canonicalPath(path),
      tabs: new Set(),
      isApart: false,
      isInFront: false,
      savedIn: null,
      isUnjudged: false,
      held: null,
      asked: null,
      notice: null,
      next: null,
      running: null,
      gone: null,
    }
    this.documents.set(key, document)
    this.work(document, 'compare')
    return document
  }

  /** No editor shows it any more */
  private left(key: string, document: OpenDocument): void {
    document.tabs.clear()
    document.isApart = false
    document.isInFront = false
    document.gone = setTimeout(() => {
      if (this.documents.get(key) === document) this.documents.delete(key)
      this.forgetKey(key)
    }, GONE_KEPT_MS)
    document.gone.unref?.()
    this.dropWithoutTab(document)
    this.judge(document)
  }

  private dropWithoutTab(document: OpenDocument): void {
    const { notice, tabs } = document
    if (!notice || tabs.has(notice.tabId)) return
    this.setNotice(document, null)
    this.leaveOpen(notice)
  }

  private judge(document: OpenDocument): void {
    if (!document.isUnjudged) return
    document.isUnjudged = false
    this.work(document, 'compare')
  }

  // ────────────────────────── comparing ──────────────────────────

  /** One look after the other; however often it was saved meanwhile, one more is enough */
  private work(document: OpenDocument, task: 'compare' | 'forget'): void {
    if (this.isClosed) return
    if (document.next !== 'forget') document.next = task
    document.running ??= this.workThrough(document)
  }

  private async workThrough(document: OpenDocument): Promise<void> {
    // the caller goes on first, and may know more a moment later
    await Promise.resolve()
    while (document.next && !this.isClosed) {
      const task = document.next
      document.next = null
      try {
        await this.look(document, task)
      } catch (error) {
        this.deps.log('[bundle] a saved document could not be compared', error)
      }
    }
    document.running = null
  }

  /** The innermost project whose list of made documents has it, when values are shared there */
  private async homeOf({ path }: OpenDocument): Promise<Home | null> {
    const { guide, service } = this.deps
    for (const { id, relPath } of service.roles.holdersOf(path)) {
      const file = await guide.readBundle(id)
      const entry = file && service.roles.entryOf(file.bundle, relPath)
      if (entry?.role !== 'made') continue
      // what a newer app wrote may mean more than this one can read
      if (file!.newer || file!.bundle.shared.length === 0) return null
      const document = { relPath: entry.path, path, ext: extOf(relPath) }
      return { id, bundle: file!.bundle, document }
    }
    return null
  }

  private async look(document: OpenDocument, task: 'compare' | 'forget'): Promise<void> {
    const { reader, service } = this.deps
    const home = await this.homeOf(document)
    document.asked = home && askedOf(home)
    if (!home) {
      document.held = null
      this.setNotice(document, null)
      return
    }
    const { id, bundle } = home
    const { relPath } = home.document
    const what = lookForOf(bundle, relPath)
    const { held } = document
    const asking = document.notice?.projectId === id ? document.notice : null
    const asked = asking?.items.flatMap(({ own }) => own) ?? []
    const open = service.state.of(id).differs.filter(({ path }) => path === relPath)
    const result = await reader.compare(home.document, {
      shared: bundle.shared.map(named),
      kept: what.kept,
      linked: what.linked,
      own: [...asked, ...open].map(({ id, value, currency, short, text }) => ({
        id,
        value,
        ...(currency !== undefined && { currency }),
        ...(short !== undefined && { short }),
        text,
      })),
      before: task === 'compare' && held?.projectId === id ? held.text : null,
    })
    if (result.status === 'refused') {
      if (!PASSING.has(result.why)) document.held = null
      return
    }
    document.held = { text: result.held, projectId: id }
    this.follow(id, open, result.own.slice(asked.length))
    // answered while the document was read
    const isAsking = document.notice === asking
    const still = isAsking ? result.own.slice(0, asked.length).filter((one) => one !== null) : []
    const fresh = result.changed.filter((one) => !still.some((each) => isSameOwn(each, one)))
    if (fresh.length > 0 || asking) await this.tell(document, home, [...still, ...fresh])
  }

  /** What was left open and is not written there any more is no question; a moved one is */
  private follow(
    projectId: ProjectId,
    open: readonly DiffersState[],
    now: readonly (OwnValue | null)[],
  ): void {
    if (open.every((entry, n) => now[n]?.text === entry.text)) return
    const { service } = this.deps
    service.state.change(projectId, (state) => {
      state.differs = state.differs.flatMap((entry) => {
        const n = open.indexOf(entry)
        if (n < 0) return [entry]
        const own = now[n]
        return own ? [{ ...entry, text: own.text }] : []
      })
    })
    service.projectChanged(projectId)
  }

  /** Asks about these values, if the other documents say something else; else about nothing */
  private async tell(document: OpenDocument, home: Home, own: readonly OwnValue[]): Promise<void> {
    const { guide, service } = this.deps
    const before = document.notice
    const found = own.length > 0 ? await service.read(home.id) : null
    const project = found && (await guide.getProject(home.id))
    // answered, or its tab is gone, while the others were read: what was asked is settled
    const settledNow = before !== document.notice ? (before?.items.flatMap((i) => i.own) ?? []) : []
    const asked = own.filter((one) => !settledNow.some((each) => isSameOwn(each, one)))
    const { items, documents, places } = found
      ? this.behind(found, home.document, asked)
      : { items: [], documents: 0, places: 0 }
    if (!project || items.length === 0) {
      this.setNotice(document, null)
      return
    }
    const { relPath } = home.document
    const plain = items.filter(({ isLinked }) => !isLinked)
    const shown = plain.length > 0 ? plain : items
    const tabId =
      document.savedIn !== null && document.tabs.has(document.savedIn)
        ? document.savedIn
        : ([...document.tabs][0] ?? null)
    const notice = (those: ChangedItem[], number: number, tab: string): OpenNotice => ({
      tabId: tab,
      projectId: home.id,
      relPath,
      items: those,
      view: {
        number,
        project: project.name,
        values: those.map(({ item, own: [first] }) => ({
          name: item.name,
          kind: item.kind,
          value: first!.value,
          ...(first!.currency !== undefined && { currency: first!.currency }),
        })),
        documents,
        places,
        ...(those[0]!.isLinked && {
          link: { file: nameIn(those[0]!.item.from!.path), label: those[0]!.item.from!.label },
        }),
      },
    })
    if (tabId === null) {
      this.setNotice(document, null)
      this.leaveOpen(notice(items, 0, ''))
      return
    }
    // a cell is a question of its own: the project's tab asks it
    const apart = items.filter((each) => !shown.includes(each))
    if (apart.length > 0) this.leaveOpen(notice(apart, 0, ''))
    const last = document.notice
    const same = last && notice(shown, last.view.number, tabId)
    const isSame = same && JSON.stringify(same.view) === JSON.stringify(last.view)
    if (isSame && last.tabId === tabId) document.notice = same
    else this.setNotice(document, notice(shown, ++this.lastNumber, tabId))
  }

  /** The values the other made documents do not follow, and how far they do not */
  private behind(
    { folder, made, looks, links }: Found,
    document: BundleDocument,
    own: readonly OwnValue[],
  ): { items: ChangedItem[]; documents: number; places: number } {
    const { platform } = this.deps
    const keyOf = (relPath: string) => comparablePath(relPath, platform)
    const isMade = (relPath: string) =>
      made.some((each) => keyOf(each.document.relPath) === keyOf(relPath))
    // hidden from the project since it was opened
    if (!isMade(document.relPath)) return { items: [], documents: 0, places: 0 }
    const others = made.flatMap(({ document: { relPath } }) => {
      const look = looks.get(relPath)
      return keyOf(relPath) !== keyOf(document.relPath) && look?.status === 'ok' ? [look.look] : []
    })
    const behind = new Map<(typeof others)[number], Set<object>>()
    const items = [...new Set(own.map(({ id }) => id))].flatMap((id): ChangedItem[] => {
      const item = itemOf(folder.bundle, id)
      if (!item) return []
      // another change may have made one of them the shared value meanwhile
      const said = mostSaid(own.filter((one) => one.id === id)).filter(
        (one) => !sameValue(item.kind, item, one),
      )
      const [first] = said
      if (!first) return []
      let isBehind = false
      for (const look of others) {
        const old = look.places.filter(
          (place) =>
            itemsOf(place).includes(id) &&
            place.tier === 'sure' &&
            !place.manual &&
            !place.kept &&
            place.held !== first.value,
        )
        if (old.length === 0) continue
        isBehind = true
        const places = behind.get(look) ?? new Set()
        for (const place of old) places.add(place)
        behind.set(look, places)
      }
      const cell = links.get(id)?.value
      const isLinked = item.from !== undefined && cell !== undefined && cell !== first.value
      return isBehind || (isLinked && isMade(item.from!.path))
        ? [{ item, own: said, isLinked }]
        : []
    })
    const places = [...behind.values()].reduce((sum, own) => sum + own.size, 0)
    return { items, documents: behind.size, places }
  }

  /** The app ends: what nobody answered is asked in the project's tab next time */
  close(): void {
    this.isClosed = true
    for (const document of this.documents.values()) {
      if (document.gone) clearTimeout(document.gone)
      if (document.notice) this.leaveOpen(document.notice)
      document.notice = null
    }
    this.documents.clear()
  }
}
