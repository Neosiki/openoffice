import type { ProjectId, ProjectSharedContext } from '@genoffice/project-store'
import type { DocumentRefusal, StoredSharedItem } from '@genoffice/project-store/bundle-api'
import { canonicalPath, samePath } from '../paths'
import type { ContextAsking } from '../project-guide'
import { sharedInWords } from '../trust'
import type { CloudVerdicts } from './cloud'
import { isSameVersion, versionOf } from './document-file'
import { extOf, nameIn, type Located, type ProjectFolder } from './documents'
import { lookForOf } from './preview'
import type { BundleState } from './state'
import type { BundleDocument, BundleReader, FileVersion } from './types'
import type { HeldValue, SharedKind, SharedValue } from './values/types'

/**
 * What of the shared content an AI request may carry. Nothing else decides that.
 *
 * A person hides words of a document from AIs by a mark in the document. The same words may
 * be a shared value, and would go out beside the document that hides them. So a value that is
 * written in a document that hides something stays here, wherever it is written there; and as
 * long as nobody can say what the documents hide, all of it does. Why is told to the person
 * only: the request says no more than that there is shared content.
 */

/** How long a request waits for documents that nobody read yet */
export const WAIT_FOR_READING_MS = 3_000

/** Kinds of files that can hold such a mark: any other hides nothing */
const MARKABLE: ReadonlySet<string> = new Set(
  'docx doc xlsx xlsm pptx hwp hwpx md markdown txt json html htm'.split(' '),
)

/**
 * Nobody reads these, an AI of this app no more than the app: what they hide stays hidden.
 * But for a damaged one in which a mark was found: other readers of the app may get through it.
 */
const UNREADABLE: ReadonlySet<DocumentRefusal> = new Set([
  'password',
  'damaged',
  'unsupported',
  // it was there a moment ago
  'gone',
])

async function versionAt(path: string): Promise<FileVersion | null> {
  const found = await versionOf(path)
  return 'refused' in found ? found.version : found
}

const isSame = (a: FileVersion | null, b: FileVersion | null): boolean =>
  a && b ? isSameVersion(a, b) : a === b

/** The items a request may carry; null: none, and it says that there are some */
type Sent = StoredSharedItem[] | null

/** The project's own tab and home: no document of theirs, so nothing to hide in it */
const NO_DOCUMENT: ContextAsking = { kind: 'home', docPath: null, hiding: false }

export interface ForAiDeps {
  platform: NodeJS.Platform
  reader: BundleReader
  state: BundleState
  cloud: CloudVerdicts
  /** The folder and its made documents as they are now; null when the project is gone */
  documentsOf(projectId: ProjectId): Promise<{ folder: ProjectFolder; located: Located } | null>
  /** None of these files is open with unsaved changes; false too when nobody can say */
  areSaved(paths: readonly string[]): Promise<boolean>
  log(message: string, error?: unknown): void
  waitMs?: number
}

/** A value of this kind that is none of `held`, for an item that is only looked for */
function otherValue(kind: SharedKind, held: readonly HeldValue[]): string | number {
  const values = new Set(held.map(({ value }) => String(value)))
  switch (kind) {
    case 'date': {
      // not on the day of one of them either: a date without a year is told by its day
      const days = new Set([...values].map((value) => value.slice(5)))
      for (let month = 1; ; month++) {
        const two = String(month % 12 || 12).padStart(2, '0')
        const day = `${two}-${String(Math.ceil(month / 12)).padStart(2, '0')}`
        if (!days.has(day)) return `1000-${day}`
      }
    }
    case 'time':
      for (let minute = 1; ; minute++) {
        const time = `03:${String(minute).padStart(2, '0')}`
        if (!values.has(time)) return time
      }
    case 'amount':
      return Number.MAX_SAFE_INTEGER
    case 'text':
      // from the part of Unicode that no text uses
      return '\uF8F0\uF8F1\uF8F2'
  }
}

const composed = ({ value, currency, short }: HeldValue): HeldValue => ({
  value: typeof value === 'string' ? value.normalize('NFC') : value,
  ...(currency && { currency }),
  ...(short && { short: short.normalize('NFC') }),
})

/** The item with its current value among the old ones: texts that only resemble one are found for those */
function everyValueOld({ id, kind, value, currency, short, was }: StoredSharedItem): SharedValue {
  const held = [{ value, currency, short }, ...was].map(composed)
  return {
    id,
    kind,
    value: otherValue(kind, held),
    ...(currency && { currency }),
    was: held,
  }
}

/**
 * The items one of whose values stands anywhere in the document: in a place of any kind, one
 * that is left as it is or linked, or in a text that only may be the value. Null when the
 * document cannot be read.
 */
export async function itemsWrittenIn(
  reader: Pick<BundleReader, 'look'>,
  document: BundleDocument,
  items: readonly StoredSharedItem[],
): Promise<Set<string> | null> {
  const written = new Set<string>()
  let left = items.map(everyValueOld)
  // a value may stand inside a longer one of another item: look again without those found
  while (left.length > 0) {
    const what = { shared: left, kept: [], linked: [], composed: true } as const
    const found = await reader.look(document, what)
    if (found.status !== 'ok') return null
    const { places, near } = found.look
    const before = written.size
    for (const { current, sharedId, others = [] } of places) {
      if (!current) for (const id of [sharedId, ...others]) written.add(id)
    }
    for (const { sharedId } of near) written.add(sharedId)
    if (written.size === before) break
    left = left.filter(({ id }) => !written.has(id))
  }
  return written
}

/** What of `task` came in time; null when it took longer. It goes on, and the next one is faster */
async function inTime<T>(task: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([task, late])
  } finally {
    clearTimeout(timer)
  }
}

export class ForAi {
  constructor(private readonly deps: ForAiDeps) {}

  /** For a project that is used with its instructions; `ProjectGuide` asks for no other */
  async sharedForAi(
    project: { id: ProjectId },
    asking: ContextAsking,
  ): Promise<ProjectSharedContext> {
    const sent = await this.sentTo(project.id, asking)
    return { items: (sent ?? []).map(sharedInWords), withheld: sent === null }
  }

  /** The ids of the items an AI is told about that asks from the project's own tab */
  async toldTo(id: ProjectId): Promise<ReadonlySet<string>> {
    const sent = await this.sentTo(id, NO_DOCUMENT)
    return new Set((sent ?? []).map((item) => item.id))
  }

  private async sentTo(id: ProjectId, asking: ContextAsking): Promise<Sent> {
    try {
      const deciding = this.decide(id, asking)
      // it may fail after nobody waits for it any more
      deciding.catch(() => {})
      return await inTime(deciding, this.deps.waitMs ?? WAIT_FOR_READING_MS)
    } catch (error) {
      this.deps.log('[bundle] nobody can say what an AI may see of the shared content', error)
      return null
    }
  }

  private async decide(id: ProjectId, asking: ContextAsking): Promise<Sent> {
    const found = await this.deps.documentsOf(id)
    if (!found) return null
    const { bundle } = found.folder
    const items = bundle.shared.filter(({ ai }) => ai !== false)
    if (items.length === 0) return []

    if (asking.hiding !== false || (await this.hidesOnDisk(asking))) return null
    const made = found.located.made.map(({ document }) => document)
    const others = this.othersThan(asking.docPath, made)
    if (!(await this.deps.areSaved(others))) return null
    const versions = new Map<string, FileVersion | null>()
    const hiding = await this.hidingAmong(found.folder, made, versions)
    if (hiding === null) return null

    const heldBack = new Set<string>()
    for (const document of hiding) {
      const written = await itemsWrittenIn(this.deps.reader, document, items)
      if (!written) return null
      for (const each of written) heldBack.add(each)
    }
    // a mark made meanwhile is in no file before it is saved
    if (!(await this.deps.areSaved(others))) return null
    // and one that was saved meanwhile was not looked at
    for (const [path, read] of versions) {
      if (!isSame(read, await versionAt(path))) return null
    }
    return items.filter((item) => !heldBack.has(item.id))
  }

  /** The editors know their windows, and not every mark: those of a header or a note are in the file */
  private async hidesOnDisk({ docPath }: ContextAsking): Promise<boolean> {
    if (docPath === null || !MARKABLE.has(extOf(docPath.replaceAll('\\', '/')))) return false
    const relPath = nameIn(docPath.replaceAll('\\', '/'))
    const document = { relPath, path: canonicalPath(docPath), ext: extOf(relPath) }
    const found = await this.deps.reader.look(document, { shared: [], kept: [], linked: [] })
    return found.status !== 'ok' || found.look.hides
  }

  /** The paths of the documents that are not the one the window shows */
  private othersThan(docPath: string | null, documents: readonly BundleDocument[]): string[] {
    const paths = documents.map(({ path }) => path)
    if (docPath === null) return paths
    const own = canonicalPath(docPath)
    return paths.filter((path) => !samePath(canonicalPath(path), own, this.deps.platform))
  }

  /**
   * The documents that hide something; null when that cannot be said of every one. `versions`
   * gets the version each answer is about.
   */
  private async hidingAmong(
    { id, bundle }: ProjectFolder,
    documents: readonly BundleDocument[],
    versions: Map<string, FileVersion | null>,
  ): Promise<BundleDocument[] | null> {
    const { cloud, reader, state } = this.deps
    const away = await cloud.among(documents.map(({ path }) => path))
    if (away.size > 0) return null
    const answers = await Promise.all(
      documents.map(async (document): Promise<BundleDocument | 'nothing' | 'unknown'> => {
        const { path, relPath } = document
        const version = await versionAt(path)
        versions.set(path, version)
        const known = state.of(id).documents[relPath]
        if (known && isSame(version, known)) return known.hides ? document : 'nothing'
        const found = await reader.look(document, lookForOf(bundle, relPath))
        if (found.status === 'refused') {
          return UNREADABLE.has(found.why) && !found.hides ? 'nothing' : 'unknown'
        }
        const { hash, hides } = found.look
        versions.set(path, found.look.version)
        state.noteRead(id, relPath, { ...found.look.version, hash, hides })
        return hides ? document : 'nothing'
      }),
    )
    if (answers.includes('unknown')) return null
    return answers.filter((answer) => typeof answer === 'object')
  }
}
