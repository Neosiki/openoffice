import { join } from 'node:path'
import type { Lang } from '@genoffice/i18n'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import type {
  AlignResult,
  BundleCounts,
  BundleDone,
  BundleSnapshot,
  ChangeList,
  DocumentRefusal,
  DocumentRole,
  DocumentRow,
  DocumentState,
  OpenBundleResult,
  PickableDocument,
  PreviewResult,
  ProposalView,
  ProposedShared,
  ProposeResult,
  RevertResult,
  SaveSharedResult,
  SharedInput,
  SharedKind,
  SharedRow,
  SharedSuggestion,
  StoredBundle,
  StoredSharedItem,
  TakeLeftResult,
  WorkspaceView,
} from '@genoffice/project-store/bundle-api'
import { BUNDLE_LIMITS } from '@genoffice/project-store/bundle-api'
import { canonicalPath, relativeInside } from '../paths'
import type { CloudOnlyResolver, VisibleFile, VisibleFileLister } from '../project-files'
import type { BundleUpdateResult } from '../project-guide'
import { createAligner, type Aligner, type AlignerDeps } from './aligner'
import { CloudVerdicts } from './cloud'
import { extOf, locate, nameIn, pathKeys, type BundleGuide } from './documents'
import { bundlePath, withOldValue, type BundleChange, type ValueSearch } from './file'
import { ForAi } from './for-ai'
import { FreedDocuments } from './freed'
import { linkView } from './links'
import type { PreviewSource } from './preview'
import { ProjectReading, tallyIn, type Found } from './project-reading'
import { Proposals, type ReadProposals } from './proposals'
import type { Reviser } from './revise/reviser'
import type { Revisions } from './revisions'
import { Roles } from './roles'
import {
  currencyFor,
  itemOf,
  namesWithSameValue,
  readName,
  readShort,
  takeValue,
  withItem,
} from './shared-items'
import { BundleState, type DiffersState, type ProposedItem } from './state'
import type { BundleReader, FileVersion } from './types'
import { parseShared, sameValue } from './values'
import type { HeldValue } from './values/types'

/**
 * The linked documents of the projects (decision 0287), as the project's tab, home and an AI
 * request meet them. The parts decide each their own thing (`roles`, `links`, `for-ai`,
 * `proposals`, `aligner`); here is what a screen asks for, and when the documents are read.
 *
 * Nothing here writes a document but `apply`, `takeLeft`, `revert` and `undoRevert`, which stand
 * for a press of the person's, and `revisions.land` for work the person started. Every argument was checked by the caller (`ipc.ts`).
 */

export interface BundleServiceDeps extends Pick<
  AlignerDeps,
  | 'dataDir'
  | 'platform'
  | 'now'
  | 'newId'
  | 'projects'
  | 'openStateOf'
  | 'leftoverCopyOf'
  | 'isShown'
  | 'openPathsOf'
  | 'reopenFile'
  | 'chooseExportPath'
  | 'aligning'
  | 'log'
  | 'writeFile'
> {
  guide: BundleGuide
  reader: BundleReader
  reviser: Reviser
  statePath: string
  /** `writeJsonAtomic` of the app */
  writeState(path: string, value: unknown): void
  /** The files of a project an AI may see */
  files: VisibleFileLister
  /** There are other files than a moment ago, or other versions: `files` walks again */
  filesChanged(): void
  /** The app itself changed the file: the search index reads it again */
  fileWritten(path: string): void
  resolveCloudOnly: CloudOnlyResolver
  /** The text the search index has for this version of a file */
  indexedText(path: string, version: FileVersion): string | null
  /** What the app made a document from; [] for any other document */
  sourcesOf(path: string): readonly string[]
  recentFiles(): readonly string[]
  /** None of these files is open with unsaved changes; false too when nobody can say */
  areSaved(paths: readonly string[]): Promise<boolean>
  /** Opens a document in its editor; whether that worked */
  openDocument(path: string): Promise<boolean>
  openWorkspace(projectId: ProjectId, view?: WorkspaceView): BundleDone
  /** The person is done with checking what the app changed in a document */
  changesConfirmed?(projectId: ProjectId, path: string): void
  language(): Lang
  /** Something shown of the project may be another thing now */
  changed(projectId: ProjectId): void
  /** The project's tab asked, and its documents were read: the folder as it is now */
  documentsRead?(projectId: ProjectId, folder: ReadFolder): void
}

/** The files an AI may see, and the documents the person makes, folder-relative */
export interface ReadFolder {
  files: readonly VisibleFile[]
  made: readonly string[]
}

export interface BundleService {
  // ---- for the project's tab and home, see `ProjectBundleApi` ----
  open(id: ProjectId): Promise<OpenBundleResult>
  saveShared(id: ProjectId, shared: SharedInput): Promise<SaveSharedResult>
  setWas(id: ProjectId, item: string, raw: string, currency?: string): Promise<SaveSharedResult>
  setShort(id: ProjectId, item: string, short: string): Promise<SaveSharedResult>
  removeShared(id: ProjectId, item: string): Promise<BundleDone>
  unlinkShared(id: ProjectId, item: string): Promise<BundleDone>
  acceptLinked(id: ProjectId, item: string): Promise<BundleDone>
  suggestions(id: ProjectId): Promise<SharedSuggestion[]>
  addSuggestions(
    id: ProjectId,
    items: readonly { key: string; name: string; link: boolean }[],
  ): Promise<BundleDone>
  dismissSuggestion(id: ProjectId, key: string): Promise<BundleDone>
  pickable(id: ProjectId): Promise<PickableDocument[]>
  setRoles(
    id: ProjectId,
    documents: readonly { path: string; role: DocumentRole }[],
  ): Promise<BundleDone>
  seenMove(id: ProjectId, path: string): BundleDone
  preview(id: ProjectId, only: { shared?: string[]; path?: string }): Promise<PreviewResult>
  apply(id: ProjectId, previewId: string, placeIds: readonly string[]): Promise<AlignResult>
  keep(id: ProjectId, previewId: string, placeIds: readonly string[]): Promise<BundleDone>
  forgetKept(id: ProjectId, only: { shared?: string; path?: string }): Promise<BundleDone>
  answerDiffers(id: ProjectId, path: string, answer: 'align' | 'keep'): Promise<BundleDone>
  changes(id: ProjectId, path: string): Promise<ChangeList | null>
  confirmChanges(id: ProjectId, path: string): Promise<BundleDone>
  takeLeft(id: ProjectId, path: string, run: string, left: string): Promise<TakeLeftResult>
  revert(id: ProjectId, path: string, force: boolean): Promise<RevertResult>
  undoRevert(id: ProjectId, path: string, force: boolean): Promise<RevertResult>
  exportCopy(id: ProjectId, path: string): Promise<BundleDone>
  proposals(id: ProjectId, ids: readonly string[]): Promise<ProposalView[]>
  settleProposal(
    id: ProjectId,
    proposal: string,
    answer: { accept: readonly number[] } | 'dismiss',
  ): Promise<BundleDone>
  openDocument(id: ProjectId, path: string): Promise<BundleDone>
  propose(id: ProjectId, items: readonly ProposedShared[]): Promise<ProposeResult>
  lastCounts(): BundleCounts
  openWorkspace(id: ProjectId, view?: WorkspaceView): BundleDone

  // ---- for the app around it ----
  sharedForAi: ForAi['sharedForAi']
  marksOf(path: string): Promise<AlignMark[]>
  onMarksChanged(listener: (path: string) => void): () => void
  /** An editor wrote the document to its file */
  documentSaved(path: string): Promise<void>
  /**
   * The app made a document from these files (none: from nothing it can name). `isAsked`: the
   * person asked for it by name
   */
  documentMade(path: string, sources: readonly string[], isAsked?: boolean): Promise<void>
  /** An AI changed the document for its project, from these files too (all folder-relative) */
  documentChanged(id: ProjectId, path: string, sources: readonly string[]): Promise<void>
  /**
   * The person has a document changed whose role nobody decided: it is one they make from now
   * on. `isNew` when it was none before, which `letGo` takes back
   */
  takeUp(id: ProjectId, path: string): Promise<BundleDone & { isNew: boolean }>
  letGo(id: ProjectId, path: string): Promise<BundleDone>
  /** A document or a folder was renamed or moved inside the app: once for a folder */
  moved(oldPath: string, newPath: string): Promise<void>
  /** The project's name, its rules or its place in the list changed */
  projectChanged(id: ProjectId): void
  /** No tab shows the project any more */
  left(id: ProjectId): void
  /** Once when the app starts */
  cleanUp(): Promise<void>
  /** The app ends: what waits is written, the threads end */
  close(): void

  // ---- for what else works on the documents of a project ----
  /** What is known of the project after a reading that began now; null when it is gone */
  read(id: ProjectId): Promise<Found | null>
  aligner: Aligner
  /** The changes of documents an AI is asked for */
  revisions: Pick<Revisions, 'mayChange' | 'heldBy' | 'land'>
  /** Hears of the saves by itself; what opens, closes and works is told to it */
  freed: FreedDocuments
  roles: Roles
  state: BundleState
  /**
   * What the person decided about values only one document holds: they are the shared ones from
   * now on (the documents stay as they are), or that document is left as it is
   */
  settleDiffers(
    id: ProjectId,
    entries: readonly DiffersState[],
    answer: 'align' | 'keep',
  ): Promise<BundleDone>
  /** Values an AI gives, checked as `propose` checks them; nothing is kept */
  readProposed(id: ProjectId, items: readonly ProposedShared[]): Promise<ReadProposals>
  /** The ids of the shared items an AI of the project's tab is told about now */
  toldTo(id: ProjectId): Promise<ReadonlySet<string>>
  /** The shared content as it is stored now; null when the project is gone */
  sharedItems(id: ProjectId): Promise<readonly StoredSharedItem[] | null>
  /** The shared values the person's own change gives these items, all in one write */
  takeValues(id: ProjectId, items: readonly ProposedItem[]): Promise<BundleDone>
}

/** `open` answers with what is known when the reading takes longer than this */
const OPEN_WAIT_MS = 80
/** A screen is told at most this often that there is more */
const TELL_EVERY_MS = 300
/** A screen that asks because it was told needs no reading of its own */
const TOLD_FRESH_MS = 2_000
const REFERENCES_SHOWN = 5
const REFERENCES_SEARCHED = 200

const SUGGESTION_KEY = /^(?:date|time|amount):[\w:.-]{1,60}$/

interface Project {
  reading: ProjectReading
  /** A screen was given an answer that a reading was still working on */
  owesTell: boolean
  tellTimer: ReturnType<typeof setTimeout> | null
  toldAt: number
}

/** After a change of the shared content was tried */
type Changed = { found: Found; item: StoredSharedItem }

export function createBundleService(deps: BundleServiceDeps): BundleService {
  const { guide, log, platform, reader } = deps
  const keyOf = pathKeys(platform)
  const cloud = new CloudVerdicts(deps.resolveCloudOnly, deps.now, log)
  const state = new BundleState({ path: deps.statePath, write: deps.writeState, log })
  const roles = new Roles({
    platform,
    now: deps.now,
    guide,
    files: deps.files,
    state,
    projects: deps.projects,
    sourcesOf: deps.sourcesOf,
    recentFiles: deps.recentFiles,
  })

  const bundleOf = async (id: ProjectId): Promise<StoredBundle | null> => {
    try {
      return (await guide.readBundle(id))?.bundle ?? null
    } catch (error) {
      log('[bundle] the shared content of a project could not be read', error)
      return null
    }
  }
  const updateBundle = (id: ProjectId, change: BundleChange): Promise<BundleUpdateResult> =>
    guide.updateBundle(id, change)

  const aligner = createAligner({
    reader,
    reviser: deps.reviser,
    dataDir: deps.dataDir,
    platform,
    now: deps.now,
    newId: deps.newId,
    projects: deps.projects,
    readBundle: bundleOf,
    updateBundle,
    roleOf: async (id, relPath) => {
      const bundle = await bundleOf(id)
      return bundle && roles.roleOf(bundle, relPath)
    },
    visibility: async (id, relPath) => (await guide.aiVisibility(id))?.isVisible(relPath) ?? false,
    isCloudOnly: (path) => cloud.isCloudOnly(path),
    openStateOf: deps.openStateOf,
    leftoverCopyOf: deps.leftoverCopyOf,
    isShown: deps.isShown,
    openPathsOf: deps.openPathsOf,
    reopenFile: deps.reopenFile,
    noteWritten: (path) => {
      cloud.isHere(path)
      deps.filesChanged()
      deps.fileWritten(path)
    },
    chooseExportPath: deps.chooseExportPath,
    ...(deps.aligning && { aligning: deps.aligning }),
    log,
    writeFile: deps.writeFile,
  })

  const documentsOf = async (id: ProjectId) => {
    const folder = await roles.folder(id)
    if (!folder) return null
    const located = await locate(folder, state.of(id).documents, {
      platform,
      reader,
      awayFrom: (paths) => cloud.among(paths),
    })
    return { folder, located }
  }

  const forAi = new ForAi({
    platform,
    reader,
    state,
    cloud,
    documentsOf,
    areSaved: deps.areSaved,
    log,
  })

  // ────────────────────────── reading, and telling the screens ──────────────────────────

  const projects = new Map<ProjectId, Project>()

  const projectOf = (id: ProjectId): Project => {
    const known = projects.get(id)
    if (known) return known
    const reading = new ProjectReading(id, {
      platform,
      reader,
      state,
      cloud,
      guide,
      aligner,
      documentsOf,
      renamed: async (folder, from, to) => {
        await roles.moved(id, from, to)
        await aligner.moved(diskPath(folder.root, from), diskPath(folder.root, to))
      },
      progress: () => {
        if (projects.get(id)?.owesTell) tell(id)
      },
      log,
    })
    const project = { reading, owesTell: false, tellTimer: null, toldAt: 0 }
    projects.set(id, project)
    return project
  }

  const tell = (id: ProjectId): void => {
    const project = projects.get(id)
    if (!project || project.tellTimer) return
    project.tellTimer = setTimeout(() => {
      project.tellTimer = null
      if (!project.reading.isRunning) project.owesTell = false
      project.toldAt = deps.now()
      deps.changed(id)
    }, TELL_EVERY_MS)
    project.tellTimer.unref?.()
  }

  /**
   * What is known after a reading that began now; null when the project is gone. Rejects when
   * the project could not be read: nothing may be changed for what was there earlier.
   */
  const read = async (id: ProjectId): Promise<Found | null> => {
    const { reading } = projectOf(id)
    await reading.again()
    if (reading.failure) throw new Error('the project could not be read')
    return reading.found
  }

  /** The project changed: a screen that shows it hears of it once it was read */
  const refresh = (id: ProjectId): void => {
    void projects
      .get(id)
      ?.reading.again()
      .then(() => tell(id))
  }

  /** An answer of the kind every change has; the screens follow */
  const done = ({ status }: BundleDone): BundleDone => ({ status })
  const changing = async (id: ProjectId, change: BundleChange): Promise<BundleDone> => {
    const result = done(await updateBundle(id, change))
    refresh(id)
    return result
  }

  // ────────────────────────── the rows ──────────────────────────

  const sharedRow = (id: ProjectId, found: Found, item: StoredSharedItem): SharedRow => {
    const { value, currency, short, kind, name } = item
    const tally = tallyIn(found).items.get(item.id)
    const link = linkView(item, found.links.get(item.id), state.of(id).cells[item.id])
    const heldBack = found.heldBack.get(item.id)
    return {
      id: item.id,
      kind,
      name,
      value,
      ...(currency !== undefined && { currency }),
      ...(short !== undefined && { short }),
      ai: item.ai !== false,
      ...(heldBack !== undefined && { heldBack: { path: heldBack } }),
      documents: tally?.documents ?? 0,
      places: tally?.places ?? 0,
      oldPlaces: tally?.oldPlaces ?? 0,
      checkPlaces: tally?.checkPlaces ?? 0,
      nowhere: isNowhere(found, item),
      ...(link && { link }),
    }
  }

  /** The documents that could be read do not hold it. What a linked cell holds stands somewhere */
  const isNowhere = (found: Found, item: StoredSharedItem): boolean => {
    const { items, documents } = tallyIn(found)
    return documents.size > 0 && !item.from && !items.get(item.id)?.isWritten
  }

  const stateOf = (
    id: ProjectId,
    {
      looks,
      blocked,
      tally,
    }: Pick<Found, 'looks' | 'blocked'> & { tally: ReturnType<typeof tallyIn> },
    { path, changed, mtimeMs }: { path: string; changed: number; mtimeMs: number },
  ): DocumentState => {
    const look = looks.get(path)
    const why = look?.status === 'refused' ? look.why : blocked.get(path)
    if (why) return { kind: 'blocked', why }
    const old = tally.documents.get(path)?.oldPlaces ?? 0
    if (old > 0) return { kind: 'old', count: old }
    const differs = state.of(id).differs.filter((entry) => entry.path === path)
    if (differs.length > 0) {
      return { kind: 'differs', shared: [...new Set(differs.map((entry) => entry.id))] }
    }
    if (changed > 0) return { kind: 'changed', count: changed }
    return { kind: 'idle', editedAt: new Date(mtimeMs).toISOString() }
  }

  const byAiOf = ({ byAi }: Found, relPath: string) =>
    Object.entries(byAi).find(([path]) => keyOf(path) === keyOf(relPath))?.[1]

  /** The row of a file in the lists */
  const documentRow = (
    id: ProjectId,
    found: Found,
    relPath: string,
    file: VisibleFile,
    unconfirmed: ReadonlyMap<string, number>,
  ): DocumentRow => {
    const { folder } = found
    const changed = unconfirmed.get(keyOf(relPath)) ?? 0
    const tally = tallyIn(found)
    const own = tally.documents.get(relPath)
    const byAi = byAiOf(found, relPath)
    return {
      path: relPath,
      name: nameIn(relPath),
      ext: file.ext,
      madeFrom: roles.madeFromNames(folder.root, file.path, roles.entryOf(folder.bundle, relPath)),
      movedByApp: state.of(id).moves.some((path) => keyOf(path) === keyOf(relPath)),
      places: own?.places ?? {},
      state: stateOf(id, { ...found, tally }, { path: relPath, changed, mtimeMs: file.mtimeMs }),
      changed,
      ...(byAi && { byAi }),
    }
  }

  /** A document the app changed that is not in the lists any more: its copy can still be saved */
  const lostRow = (relPath: string, changed: number, why: DocumentRefusal): DocumentRow => ({
    path: relPath,
    name: nameIn(relPath),
    ext: extOf(relPath),
    madeFrom: [],
    movedByApp: false,
    places: {},
    state: { kind: 'blocked', why },
    changed,
  })

  const snapshotOf = async (id: ProjectId, found: Found): Promise<BundleSnapshot | null> => {
    const project = await guide.getProject(id)
    if (!project || project.missing) return null
    const { folder, made } = found
    const { bundle, files } = folder
    const unconfirmed = new Map(
      Object.entries(found.unconfirmed).map(([path, places]) => [keyOf(path), places]),
    )
    const isMade = new Set(made.map(({ document }) => keyOf(document.relPath)))
    const others = files.filter(({ relPath }) => !isMade.has(keyOf(relPath)))
    const isChanged = ({ relPath }: VisibleFile) => (unconfirmed.get(keyOf(relPath)) ?? 0) > 0
    // what the person still has to confirm must not be out of sight
    const reference = [...others.filter(isChanged), ...others.filter((file) => !isChanged(file))]
    const shown = reference.slice(0, Math.max(REFERENCES_SHOWN, others.filter(isChanged).length))
    const listed = new Set(files.map(({ relPath }) => keyOf(relPath)))
    const lost = Object.entries(found.unconfirmed).filter(
      ([path, places]) => places > 0 && !listed.has(keyOf(path)),
    )
    const trust = guide.trustState(id)
    return {
      status: 'ok',
      project: { id, name: project.name, folderPath: folder.root },
      // a project nobody confirmed is used without its instructions
      trust: trust === 'use' ? 'use' : 'without',
      unwritable: guide.isUnwritable(id),
      newer: folder.newer,
      firstTime: !bundle.documents.some(({ role }) => role === 'made'),
      shared: bundle.shared.map((item) => sharedRow(id, found, item)),
      made: [
        ...made.map(({ document, file }) =>
          documentRow(id, found, document.relPath, file!, unconfirmed),
        ),
        ...lost.map(([path, places]) => {
          const isHidden = !folder.visibility.isVisible(path)
          return lostRow(path, places, isHidden ? 'hidden-file' : 'gone')
        }),
      ],
      reference: shown.map((file) => documentRow(id, found, file.relPath, file, unconfirmed)),
      otherCount: others.length - shown.length,
      suggestionCount: found.suggestions.length,
      counting: false,
      defaultCurrency: currencyFor(found.values.values(), deps.language()),
    }
  }

  const open = async (id: ProjectId): Promise<OpenBundleResult> => {
    const project = projectOf(id)
    const { reading } = project
    const isTold = deps.now() - project.toldAt < TOLD_FRESH_MS
    project.toldAt = 0
    // asked for a reason of its own: a file may have changed after the running reading saw it
    const reads = isTold && reading.isStarted ? reading.current() : reading.again()
    let isDone = false
    const end = reads.then(() => {
      isDone = true
    })
    await reading.known()
    await Promise.race([end, new Promise((resolve) => setTimeout(resolve, OPEN_WAIT_MS))])
    const { found } = reading
    if (!found && reading.failure) throw new Error('the project could not be read')
    const isCounting = !isDone
    if (isCounting) {
      project.owesTell = true
      void end.then(() => tell(id))
    }
    void end.then(() => tellRead(id, reading))
    const snapshot = found && (await snapshotOf(id, found))
    return snapshot ? { ...snapshot, counting: isCounting } : { status: 'missing' }
  }

  const tellRead = (id: ProjectId, { found, failure }: ProjectReading): void => {
    if (!found || failure) return
    const { bundle, files } = found.folder
    const made = bundle.documents.filter(({ role }) => role === 'made').map(({ path }) => path)
    deps.documentsRead?.(id, { files, made })
  }

  // ────────────────────────── shared content ──────────────────────────

  /** Whether some made document holds the value an item has now */
  const searchFor = ({ made, looks }: Found, id: string): ValueSearch => {
    const search = { found: false, unread: false }
    for (const { document } of made) {
      const result = looks.get(document.relPath)
      if (result?.status !== 'ok') search.unread = true
      else {
        search.found ||= result.look.places.some(
          ({ sharedId, current }) => current && sharedId === id,
        )
      }
    }
    return search
  }

  /**
   * One change of one item, after the documents were read for what it is about, and the
   * answer once they were read for what it is now.
   */
  const changeItem = async (
    id: ProjectId,
    itemId: string,
    change: (item: StoredSharedItem | undefined, found: Found) => StoredSharedItem | null,
  ): Promise<Changed | BundleDone> => {
    const found = await read(id)
    if (!found) return { status: 'missing' }
    const result = await updateBundle(id, (bundle) => {
      const next = change(itemOf(bundle, itemId), found)
      return next && withItem(bundle, next)
    })
    if (result.status !== 'ok') return done(result)
    const now = await read(id)
    const item = itemOf(result.bundle, itemId)
    tell(id)
    return now && item ? { found: now, item } : { status: 'missing' }
  }

  const savedAs = (changed: Changed | BundleDone): SaveSharedResult => {
    if ('status' in changed) {
      return changed.status === 'ok' || changed.status === 'invalid'
        ? { status: 'invalid', field: 'value' }
        : { status: changed.status }
    }
    const { found, item } = changed
    const tally = tallyIn(found).items.get(item.id)
    return {
      status: 'ok',
      id: item.id,
      sameAs: namesWithSameValue(found.folder.bundle, item),
      nowhere: isNowhere(found, item),
      toAlign: (tally?.oldPlaces ?? 0) + (tally?.checkPlaces ?? 0),
    }
  }

  /** The person changed the value beside its cell: the cell has moved on when it changes again */
  const settleCells = (id: ProjectId, found: Found, items: readonly string[]): void => {
    const read = items.flatMap((item) => {
      const value = found.links.get(item)?.value
      return value === undefined ? [] : [[item, value] as const]
    })
    if (read.length === 0) return
    state.change(id, ({ cells }) => {
      for (const [item, value] of read) cells[item] = value
    })
  }

  const saveShared = async (id: ProjectId, input: SharedInput): Promise<SaveSharedResult> => {
    const name = readName(input.name)
    if (name === null) return { status: 'invalid', field: 'name' }
    const known = input.id === undefined ? undefined : await bundleOf(id)
    if (known === null) return { status: 'missing' }
    const before = known && itemOf(known, input.id!)
    if (known && (!before || before.kind !== input.kind))
      return { status: 'invalid', field: 'value' }

    const { kind } = input
    const held = parseShared(kind, input.raw, input.currency ?? before?.currency)
    if (!held) return unreadable(kind, input.raw)
    const short = kind === 'text' ? readShort(input.short, held.value) : ''
    if (short === null) return { status: 'invalid', field: 'short' }
    const next: HeldValue = { ...held, ...(short && { short }) }

    const itemId = input.id ?? deps.newId()
    const changed = await changeItem(id, itemId, (item, found) => {
      // taken off the list in another window meanwhile
      if (input.id !== undefined && !item) return null
      const isNew = item === undefined
      const base: StoredSharedItem = item ?? { id: itemId, name, kind, ...next, was: [] }
      const searched = itemOf(found.folder.bundle, itemId)
      const taken = isNew ? base : takeValue(base, next, searched, searchFor(found, itemId))
      return withAi({ ...taken, name }, input.ai)
    })
    if (!('status' in changed) && before?.from && before.value !== changed.item.value) {
      settleCells(id, changed.found, [itemId])
    }
    return savedAs(changed)
  }

  const setWas: BundleService['setWas'] = async (id, itemId, raw, currency) => {
    const before = itemOf((await bundleOf(id)) ?? NO_BUNDLE, itemId)
    if (!before) return { status: 'missing' }
    const old = parseShared(before.kind, raw, currency ?? before.currency)
    if (!old) return unreadable(before.kind, raw)
    return savedAs(await changeItem(id, itemId, (item) => (item ? withOldValue(item, old) : null)))
  }

  const setShort: BundleService['setShort'] = async (id, itemId, raw) => {
    const before = itemOf((await bundleOf(id)) ?? NO_BUNDLE, itemId)
    if (!before) return { status: 'missing' }
    const short = readShort(raw, before.value)
    if (before.kind !== 'text' || !short) return { status: 'invalid', field: 'short' }
    return savedAs(
      await changeItem(id, itemId, (item, found) => {
        if (!item) return null
        const searched = itemOf(found.folder.bundle, itemId)
        return takeValue(item, { value: item.value, short }, searched, searchFor(found, itemId))
      }),
    )
  }

  /** New values for several items at once, as the person's own change gives them */
  const takeValues: BundleService['takeValues'] = async (id, items) => {
    const found = await read(id)
    if (!found) return { status: 'missing' }
    const settled: string[] = []
    const result = await updateBundle(id, (bundle) =>
      items.reduce((now, { id: itemId, name, kind, value, currency, short }) => {
        const next: HeldValue = { value, ...(currency && { currency }), ...(short && { short }) }
        const item = itemId === undefined ? undefined : itemOf(now, itemId)
        if (!item || item.kind !== kind) {
          return withItem(now, { id: deps.newId(), name, kind, ...next, was: [] })
        }
        const searched = itemOf(found.folder.bundle, item.id)
        if (item.from && item.value !== value) settled.push(item.id)
        return withItem(now, takeValue(item, next, searched, searchFor(found, item.id)))
      }, bundle),
    )
    if (result.status === 'ok') settleCells(id, found, settled)
    refresh(id)
    return done(result)
  }

  const removeShared: BundleService['removeShared'] = (id, itemId) =>
    changing(id, (bundle) =>
      itemOf(bundle, itemId)
        ? {
            ...bundle,
            shared: bundle.shared.filter((item) => item.id !== itemId),
            kept: bundle.kept.filter((entry) => entry.id !== itemId),
          }
        : null,
    )

  const unlinkShared: BundleService['unlinkShared'] = (id, itemId) =>
    changing(id, (bundle) => {
      const item = itemOf(bundle, itemId)
      if (!item?.from) return null
      const { from: _from, ...rest } = item
      return withItem(bundle, rest)
    })

  const acceptLinked: BundleService['acceptLinked'] = async (id, itemId) => {
    const found = await read(id)
    if (!found) return { status: 'missing' }
    const cell = found.links.get(itemId)
    const item = itemOf(found.folder.bundle, itemId)
    if (!item || cell?.value === undefined) return { status: 'invalid' }
    const { name, kind, currency } = item
    const { value } = cell
    // a cell says nothing of a short form
    return takeValues(id, [{ id: itemId, name, kind, value, ...(currency && { currency }) }])
  }

  // ────────────────────────── suggestions ──────────────────────────

  const suggestions = async (id: ProjectId): Promise<SharedSuggestion[]> =>
    ((await read(id))?.suggestions ?? []).map(({ from: _from, ...suggestion }) => suggestion)

  const addSuggestions: BundleService['addSuggestions'] = async (id, items) => {
    const found = await read(id)
    if (!found) return { status: 'missing' }
    const added: StoredSharedItem[] = []
    for (const { key, name: raw, link } of items) {
      const suggestion = found.suggestions.find((each) => each.key === key)
      const name = readName(raw)
      if (!suggestion || name === null) return { status: 'invalid' }
      const { kind, value, currency, from } = suggestion
      added.push({
        id: deps.newId(),
        name,
        kind,
        value,
        ...(currency !== undefined && { currency }),
        was: [],
        ...(link && from && { from }),
      })
    }
    if (added.length === 0) return { status: 'ok' }
    // another window may have added the same one a moment ago
    const isNew = ({ shared }: StoredBundle, item: StoredSharedItem) =>
      !shared.some((each) => each.kind === item.kind && sameValue(item.kind, each, item))
    return changing(id, (bundle) => ({
      ...bundle,
      shared: [...bundle.shared, ...added.filter((item) => isNew(bundle, item))],
    }))
  }

  const dismissSuggestion: BundleService['dismissSuggestion'] = async (id, key) => {
    if (!SUGGESTION_KEY.test(key)) return { status: 'invalid' }
    return changing(id, (bundle) =>
      bundle.dismissed.includes(key)
        ? null
        : { ...bundle, dismissed: [...bundle.dismissed, key].slice(-BUNDLE_LIMITS.dismissed) },
    )
  }

  // ────────────────────────── aligning ──────────────────────────

  /** Which reference documents hold an old value, by path and version, for one question */
  let referencesFor = ''
  let referencesHeld = new Map<string, boolean>()

  /** How many of the newest reference documents hold an old value, by the search index's text */
  const countReferences = async (
    { made, folder: { files } }: Found,
    shared: readonly StoredSharedItem[],
  ): Promise<number> => {
    const asked = shared.filter(({ was }) => was.length > 0)
    if (asked.length === 0) return 0
    const isMade = new Set(made.map(({ document }) => keyOf(document.relPath)))
    const question = JSON.stringify(
      asked.map(({ kind, value, currency, short, was }) => [kind, value, currency, short, was]),
    )
    if (question !== referencesFor) {
      referencesFor = question
      referencesHeld = new Map()
    }
    const known = referencesHeld
    const versions = files
      .filter(({ relPath }) => !isMade.has(keyOf(relPath)))
      .slice(0, REFERENCES_SEARCHED)
      .map(({ path, mtimeMs, sizeBytes }) => ({
        key: `${path} ${mtimeMs} ${sizeBytes}`,
        path,
        version: { mtimeMs, size: sizeBytes },
      }))
    for (const { key, path, version } of versions) {
      if (known.has(key)) continue
      const text = deps.indexedText(path, version)
      // the index may read it later
      if (text === null) continue
      const [holds] = await reader.holdOld([text], asked)
      known.set(key, holds === true)
    }
    return versions.filter(({ key }) => known.get(key)).length
  }

  const preview: BundleService['preview'] = async (id, { shared: only, path }) => {
    const found = await read(id)
    if (!found) return { status: 'missing' }
    const { shared } = found.folder.bundle
    const sources: PreviewSource[] = []
    for (const { document } of found.made) {
      if (path !== undefined && keyOf(document.relPath) !== keyOf(path)) continue
      const result = found.looks.get(document.relPath)
      if (!result) continue
      const open = deps.isShown(document.path)
      if (result.status === 'refused') {
        sources.push({ document, look: null, refused: result.why, open })
        continue
      }
      const { look } = result
      // the reading asked it of the documents with places it counts as old
      const wasAsked = tallyIn(found).documents.get(document.relPath)?.oldPlaces
      const isAsked = !wasAsked && look.places.some(({ current }) => !current)
      const refused = isAsked
        ? await aligner.whyNot(id, document)
        : found.blocked.get(document.relPath)
      sources.push({ document, look, ...(refused && { refused }), open })
    }
    const asked = only ? shared.filter((item) => only.includes(item.id)) : shared
    return aligner.preview(id, {
      sources,
      shared,
      references: await countReferences(found, asked),
      ...(only && { only }),
    })
  }

  const apply: BundleService['apply'] = async (id, previewId, placeIds) => {
    const file = await guide.readBundle(id)
    if (!file) return { status: 'missing' }
    // what a newer app wrote may mean more than this one can read
    if (file.newer) return { status: 'invalid' }
    const result = await aligner.apply(id, previewId, placeIds)
    refresh(id)
    return result
  }

  /** What the aligner answers, and the screens read the project again */
  const andRefresh = async <T>(id: ProjectId, answer: Promise<T>): Promise<T> => {
    try {
      return await answer
    } finally {
      refresh(id)
    }
  }

  const answerDiffers: BundleService['answerDiffers'] = async (id, path, answer) => {
    const isAsked = (entry: DiffersState) => keyOf(entry.path) === keyOf(path)
    const entries = state.of(id).differs.filter(isAsked)
    return entries.length === 0 ? { status: 'invalid' } : settleDiffers(id, entries, answer)
  }

  const settleDiffers: BundleService['settleDiffers'] = async (id, entries, answer) => {
    const result =
      answer === 'align'
        ? await alignTo(id, entries)
        : done(
            await updateBundle(id, (bundle) => ({
              ...bundle,
              kept: [
                ...bundle.kept,
                ...entries.flatMap((entry) => {
                  const item = itemOf(bundle, entry.id)
                  if (!item) return []
                  const { value, text } = entry
                  return [{ path: entry.path, id: item.id, value, against: item.value, text }]
                }),
              ],
            })),
          )
    if (result.status === 'ok') {
      state.change(id, (project) => {
        project.differs = project.differs.filter((entry) => !entries.includes(entry))
      })
      refresh(id)
    }
    return result
  }

  /** The shared values become what this document says; the documents stay as they are */
  const alignTo = async (id: ProjectId, entries: readonly DiffersState[]): Promise<BundleDone> => {
    const bundle = await bundleOf(id)
    if (!bundle) return { status: 'missing' }
    const items = new Map<string, ProposedItem>()
    for (const { id: itemId, value, currency, short } of entries) {
      const item = itemOf(bundle, itemId)
      if (!item) continue
      const held = { value, ...(currency && { currency }), ...(short && { short }) }
      items.set(itemId, { id: itemId, name: item.name, kind: item.kind, ...held })
    }
    return takeValues(id, [...items.values()])
  }

  // used without its instructions, a project tells an AI nothing of its shared content
  const toldTo = async (id: ProjectId): Promise<ReadonlySet<string>> =>
    guide.trustState(id) === 'use' ? forAi.toldTo(id) : new Set<string>()

  const proposals = new Proposals({
    state,
    newId: deps.newId,
    language: deps.language,
    bundleOf,
    toldTo,
    currencyOf: (id) =>
      currencyFor(projects.get(id)?.reading.found?.values.values() ?? [], deps.language()),
    take: takeValues,
  })

  const openDocument: BundleService['openDocument'] = async (id, path) => {
    const folder = await roles.folder(id)
    const file = folder?.files.find(({ relPath }) => keyOf(relPath) === keyOf(path))
    if (!file) return { status: 'missing' }
    return { status: (await deps.openDocument(file.path)) ? 'ok' : 'invalid' }
  }

  // ────────────────────────── what happens in the app ──────────────────────────

  /** One after the other: two saves of new documents must not both think they are the first */
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(task: () => Promise<T>, otherwise: T): Promise<T> => {
    const turn = last.then(task).catch((error: unknown) => {
      log('[bundle] a change of a document could not be followed', error)
      return otherwise
    })
    last = turn
    return turn
  }

  const freed = new FreedDocuments({ platform, log })
  const documentSaved: BundleService['documentSaved'] = async (path) => {
    await followSaved(path)
    freed.saved(path)
  }
  const followSaved = (path: string): Promise<void> =>
    inTurn(async () => {
      cloud.isHere(path)
      deps.filesChanged()
      const joined = await roles.edited(path)
      for (const { id, relPath } of roles.holdersOf(path)) {
        const isListed = projects.has(id)
        if (isListed) refresh(id)
        // its tab is closed: only what must not wait for it
        else if (id === joined || (await hasPart(id, relPath))) await lookAt(id, relPath, path)
      }
    }, undefined)

  const hasPart = async (id: ProjectId, relPath: string): Promise<boolean> => {
    const bundle = await bundleOf(id)
    if (bundle && roles.roleOf(bundle, relPath) === 'made') return true
    return (await aligner.copied(id)).some((path) => keyOf(path) === keyOf(relPath))
  }

  /** What the document hides from AIs now, and whether it has a password */
  const lookAt = async (id: ProjectId, relPath: string, path: string): Promise<void> => {
    const document = { relPath, path: canonicalPath(path), ext: extOf(relPath) }
    const result = await reader.look(document, { shared: [], kept: [], linked: [] })
    if (result.status === 'refused') {
      if (result.why === 'password') await aligner.forgetProtected(document.path)
      return
    }
    const bundle = await bundleOf(id)
    const entry = bundle && roles.entryOf(bundle, relPath)
    if (entry?.role !== 'made') return
    const { version, hash, hides } = result.look
    state.noteRead(id, entry.path, { ...version, hash, hides })
  }

  const documentMade: BundleService['documentMade'] = (path, sources, isAsked) =>
    inTurn(async () => {
      deps.filesChanged()
      const id = await roles.made(path, sources, isAsked)
      if (id) refresh(id)
    }, undefined)

  const documentChanged: BundleService['documentChanged'] = (id, path, sources) =>
    inTurn(async () => {
      await roles.changed(id, path, sources)
      refresh(id)
    }, undefined)

  const moved: BundleService['moved'] = (oldPath, newPath) =>
    inTurn(async () => {
      deps.filesChanged()
      const [from, to] = [canonicalPath(oldPath), canonicalPath(newPath)]
      for (const { id, root } of deps.projects()) {
        const oldRel = bundlePath(relativeInside(root, from, platform))
        const newRel = bundlePath(relativeInside(root, to, platform))
        if (oldRel !== null && newRel !== null) await roles.moved(id, oldRel, newRel)
        if (oldRel !== null || newRel !== null) refresh(id)
      }
      await aligner.moved(oldPath, newPath)
    }, undefined)

  /** What is remembered of projects that left the list, but for one whose copies still wait */
  const forgetUnlisted = async (): Promise<void> => {
    // an empty list may be one that could not be read
    if (deps.projects().length === 0) return
    for (const id of state.ids()) {
      try {
        // a project whose folder is not there now is still on the list
        if (await guide.getProject(id)) continue
        if ((await aligner.copied(id)).length === 0) state.forget(id)
      } catch (error) {
        log('[bundle] nobody can say whether a project is still used', error)
      }
    }
  }

  return {
    open,
    saveShared,
    setWas,
    setShort,
    removeShared,
    unlinkShared,
    acceptLinked,
    suggestions,
    addSuggestions,
    dismissSuggestion,
    async pickable(id) {
      // the person may have put the files there a moment ago
      deps.filesChanged()
      const folder = await roles.folder(id)
      return folder ? roles.pickable(folder) : []
    },
    async setRoles(id, documents) {
      const folder = await roles.folder(id)
      if (!folder) return { status: 'missing' }
      return andRefresh(id, roles.setRoles(folder, documents))
    },
    seenMove(id, path) {
      roles.seenMove(id, path)
      return { status: 'ok' }
    },
    preview,
    apply,
    keep: (id, previewId, placeIds) => andRefresh(id, aligner.keep(id, previewId, placeIds)),
    forgetKept: (id, only) => andRefresh(id, aligner.forgetKept(id, only)),
    answerDiffers,
    changes: (id, path) => aligner.changes(id, path),
    confirmChanges: async (id, path) => {
      const result = await andRefresh(id, aligner.confirm(id, path))
      if (result.status === 'ok') deps.changesConfirmed?.(id, path)
      return result
    },
    takeLeft: (id, path, run, left) =>
      andRefresh(id, aligner.revisions.takeLeft(id, path, run, left)),
    revert: (id, path, force) => andRefresh(id, aligner.revert(id, path, { force })),
    undoRevert: (id, path, force) => andRefresh(id, aligner.undoRevert(id, path, { force })),
    exportCopy: (id, path) => aligner.exportCopy(id, path),
    proposals: (id, ids) => proposals.views(id, ids),
    settleProposal: (id, proposal, answer) => proposals.settle(id, proposal, answer),
    openDocument,
    propose: (id, items) => proposals.propose(id, items),
    lastCounts() {
      const listed = deps.projects().flatMap(({ id }) => {
        const { counts } = state.of(id)
        return counts ? [[id, { ...counts }] as const] : []
      })
      return Object.fromEntries(listed)
    },
    openWorkspace: (id, view) =>
      isValidProjectId(id) ? deps.openWorkspace(id, view) : { status: 'missing' },

    sharedForAi: (project, asking) => forAi.sharedForAi(project, asking),
    marksOf: (path) => aligner.marksOf(path),
    onMarksChanged: (listener) => aligner.onMarksChanged(listener),
    documentSaved,
    documentMade,
    documentChanged,
    takeUp: (id, path) => andRefresh(id, roles.takeUp(id, path)),
    letGo: (id, path) => andRefresh(id, roles.letGo(id, path)),
    moved,
    projectChanged: refresh,
    left(id) {
      const project = projects.get(id)
      if (project?.tellTimer) clearTimeout(project.tellTimer)
      projects.delete(id)
      aligner.forgetPreviews(id)
    },
    async cleanUp() {
      await aligner.cleanUp()
      await forgetUnlisted()
    },
    close() {
      for (const id of [...projects.keys()]) this.left(id)
      state.close()
      reader.close()
    },

    read,
    aligner,
    revisions: {
      mayChange: (...about) => aligner.revisions.mayChange(...about),
      heldBy: (...about) => aligner.revisions.heldBy(...about),
      land: (ask) => andRefresh(ask.projectId, aligner.revisions.land(ask)),
    },
    freed,
    roles,
    state,
    settleDiffers,
    readProposed: (id, items) => proposals.read(id, items),
    toldTo,
    sharedItems: async (id) => (await bundleOf(id))?.shared ?? null,
    takeValues,
  }
}

const NO_BUNDLE: StoredBundle = { version: 1, shared: [], documents: [], kept: [], dismissed: [] }

/** A value that reads well without the currency it came with has a wrong one */
const unreadable = (kind: SharedKind, raw: string): SaveSharedResult => ({
  status: 'invalid',
  field: kind === 'amount' && parseShared(kind, raw) !== null ? 'currency' : 'value',
})

const diskPath = (root: string, relPath: string): string => join(root, ...relPath.split('/'))

/** Without the key it goes to an AI: the file says only what is out of the ordinary */
function withAi(item: StoredSharedItem, ai: boolean | undefined): StoredSharedItem {
  if (ai === undefined) return item
  const { ai: _ai, ...rest } = item
  return ai ? rest : { ...rest, ai }
}
