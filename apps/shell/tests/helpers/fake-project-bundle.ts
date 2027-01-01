import { vi } from 'vitest'
import type { ProjectChangedEvent, ProjectListItem } from '@genoffice/project-store'
import type {
  AlignedDocument,
  AlignPreview,
  BundleSnapshot,
  DocumentRow,
  PickableDocument,
  PreviewDocument,
  PreviewPlace,
  ProjectBundleApi,
  SharedRow,
  ShownView,
  WorkspaceView,
} from '@genoffice/project-store/bundle-api'

/** A project's tab without main: a project, its documents and bridges that record what is asked */

export const PROJECT: ProjectListItem = {
  id: 'p1',
  name: 'Spring workshop',
  path: 'D:\\work\\spring',
  pinned: false,
  lastUsedAt: '2026-12-01T00:00:00.000Z',
  missing: false,
  unwritable: false,
  syncFolder: false,
}

export function sharedRow(patch: Partial<SharedRow> = {}): SharedRow {
  return {
    id: 'day',
    kind: 'date',
    name: 'Date',
    value: '2027-03-13',
    ai: true,
    documents: 2,
    places: 3,
    oldPlaces: 0,
    checkPlaces: 0,
    nowhere: false,
    ...patch,
  }
}

export function documentRow(path: string, patch: Partial<DocumentRow> = {}): DocumentRow {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return {
    path,
    name,
    ext: name.slice(name.lastIndexOf('.') + 1),
    madeFrom: [],
    movedByApp: false,
    places: {},
    state: { kind: 'idle', editedAt: new Date(Date.now() - 86_400_000).toISOString() },
    changed: 0,
    ...patch,
  }
}

export function snapshotOf(patch: Partial<BundleSnapshot> = {}): BundleSnapshot {
  return {
    status: 'ok',
    project: { id: PROJECT.id, name: PROJECT.name, folderPath: PROJECT.path },
    trust: 'use',
    unwritable: false,
    newer: false,
    firstTime: false,
    shared: [sharedRow()],
    made: [
      documentRow('plan.hwp', { places: { day: 2 } }),
      documentRow('notice.docx', { places: { day: 1 } }),
      documentRow('budget.xlsx'),
    ],
    reference: [documentRow('ideas.xmind'), documentRow('old/plan 2026.hwp')],
    otherCount: 41,
    suggestionCount: 0,
    counting: false,
    defaultCurrency: 'KRW',
    ...patch,
  }
}

export const PICKABLE: PickableDocument[] = [
  { path: 'notice.docx', name: 'notice.docx', ext: 'docx', picked: true },
  { path: 'budget.xlsx', name: 'budget.xlsx', ext: 'xlsx', picked: true },
  { path: 'old/plan 2026.hwp', name: 'plan 2026.hwp', ext: 'hwp', picked: false },
].map((each) => ({ ...each, editedAt: '2026-12-20T00:00:00.000Z' }))

export function placeOf(id: string, patch: Partial<PreviewPlace> = {}): PreviewPlace {
  return {
    id,
    sharedId: 'day',
    where: { area: 'body' },
    before: `${id}: `,
    was: 'March 13',
    now: 'March 21',
    after: '.',
    tier: 'sure',
    ...patch,
  }
}

export function previewDocument(
  path: string,
  places: PreviewPlace[],
  patch: Partial<PreviewDocument> = {},
): PreviewDocument {
  return {
    path,
    name: path.slice(path.lastIndexOf('/') + 1),
    open: false,
    tracked: false,
    places,
    near: { shown: [], more: 0 },
    manual: [],
    kept: 0,
    ...patch,
  }
}

export function previewOf(
  documents: PreviewDocument[],
  patch: Partial<AlignPreview> = {},
): AlignPreview {
  return {
    status: 'ok',
    previewId: 'first',
    askShort: [],
    documents,
    references: 0,
    unread: [],
    ...patch,
  }
}

export function alignedDocument(
  path: string,
  changed: number,
  patch: Partial<AlignedDocument> = {},
): AlignedDocument {
  return { path, changed, left: { old: [], check: 0, manual: 0, near: 0 }, ...patch }
}

export function fakeBundleBridge(first: BundleSnapshot = snapshotOf()) {
  const listeners = {
    changed: new Set<(event: { projectId: string }) => void>(),
    view: new Set<(event: { projectId: string } & ShownView) => void>(),
  }
  const ok = () => vi.fn(async () => ({ status: 'ok' as const }))
  const saved = () =>
    vi.fn(async () => ({
      status: 'ok' as const,
      id: 'day',
      sameAs: [] as string[],
      nowhere: false,
      toAlign: 0,
    }))
  const fake = {
    /** what `open` answers next */
    snapshot: first,
    listeners,
    changed: (projectId = PROJECT.id) => {
      for (const listener of listeners.changed) listener({ projectId })
    },
    showView: (view: WorkspaceView | ShownView, projectId = PROJECT.id) => {
      const event = { projectId, ...(typeof view === 'string' ? { view } : view) }
      for (const listener of listeners.view) listener(event)
    },
    open: vi.fn<ProjectBundleApi['open']>(async () => fake.snapshot),
    pickable: vi.fn(async () => PICKABLE),
    saveShared: saved() as ReturnType<typeof vi.fn>,
    setWas: saved() as ReturnType<typeof vi.fn>,
    removeShared: ok() as ReturnType<typeof vi.fn>,
    unlinkShared: ok() as ReturnType<typeof vi.fn>,
    acceptLinked: ok() as ReturnType<typeof vi.fn>,
    setRoles: ok() as ReturnType<typeof vi.fn>,
    seenMove: ok() as ReturnType<typeof vi.fn>,
    answerDiffers: ok() as ReturnType<typeof vi.fn>,
    openDocument: ok() as ReturnType<typeof vi.fn>,
    preview: vi.fn<ProjectBundleApi['preview']>(async () => previewOf([])),
    apply: vi.fn<ProjectBundleApi['apply']>(async () => ({
      status: 'ok',
      documents: [],
      kept: 0,
      references: 0,
    })),
    keep: ok() as ReturnType<typeof vi.fn>,
    forgetKept: ok() as ReturnType<typeof vi.fn>,
    setShort: saved() as ReturnType<typeof vi.fn>,
    changes: vi.fn<ProjectBundleApi['changes']>(async () => null),
    takeLeft: vi.fn<ProjectBundleApi['takeLeft']>(async () => ({ status: 'ok' })),
    confirmChanges: ok() as ReturnType<typeof vi.fn>,
    revert: vi.fn<ProjectBundleApi['revert']>(async () => ({ status: 'ok' })),
    undoRevert: vi.fn<ProjectBundleApi['undoRevert']>(async () => ({ status: 'ok' })),
    exportCopy: ok() as ReturnType<typeof vi.fn>,
    suggestions: vi.fn<ProjectBundleApi['suggestions']>(async () => []),
    addSuggestions: ok() as ReturnType<typeof vi.fn>,
    dismissSuggestion: ok() as ReturnType<typeof vi.fn>,
    propose: vi.fn<ProjectBundleApi['propose']>(async () => ({ status: 'invalid', why: 'No.' })),
    proposals: vi.fn<ProjectBundleApi['proposals']>(async ({ ids }) =>
      ids.map((id) => ({ id, state: 'unknown', items: [] })),
    ),
    settleProposal: vi.fn<ProjectBundleApi['settleProposal']>(async () => ({ status: 'ok' })),
    onChanged: (listener: (event: { projectId: string }) => void) => {
      listeners.changed.add(listener)
      return () => listeners.changed.delete(listener)
    },
    onShowView: (listener: (event: { projectId: string } & ShownView) => void) => {
      listeners.view.add(listener)
      return () => listeners.view.delete(listener)
    },
  }
  return fake
}

export type FakeBundleBridge = ReturnType<typeof fakeBundleBridge>

export function fakeFolderBridge() {
  const listeners = new Set<(event: ProjectChangedEvent) => void>()
  const fake = {
    project: PROJECT as ProjectListItem | null,
    changed: (part: ProjectChangedEvent['part'] = 'settings') => {
      for (const listener of listeners) listener({ projectId: PROJECT.id, part })
    },
    listProjects: vi.fn(async () => (fake.project ? [fake.project] : [])),
    addIgnore: vi.fn(async () => ({ status: 'ok' })) as ReturnType<typeof vi.fn>,
    onProjectChanged: (listener: (event: ProjectChangedEvent) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return fake
}
