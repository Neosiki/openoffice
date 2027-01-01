import { vi } from 'vitest'
import type {
  DraftFile,
  PlannedDocument,
  ProjectWorkApi,
  RuleCard,
  RulesDraft,
  WorkDocument,
  WorkPlan,
  WorkSnapshot,
  WorkStart,
  WorkState,
} from '@genoffice/project-store/work-api'
import { DEFAULT_WORK_SETTINGS } from '@genoffice/project-store/work-api'
import { PROJECT } from './fake-project-bundle'

/** Documents handed to the AI, without main: a plan of four, and a bridge that records what is asked */

export const PLANNED: PlannedDocument[] = [
  { id: 'plan', name: 'Plan.hwpx', format: 'hwpx', from: ['old/Plan 2026.hwp'], after: [] },
  { id: 'budget', name: 'Budget.xlsx', format: 'xlsx', from: ['Budget 2026.xlsx'], after: [] },
  {
    id: 'notice',
    name: 'Notice.docx',
    format: 'docx',
    from: ['a.docx', 'b.docx', 'c.docx'],
    after: ['plan'],
  },
  { id: 'talk', name: 'Talk.pptx', format: 'pptx', from: [], after: ['plan', 'budget'] },
]

export const PLAN: WorkPlan = {
  id: 'plan-1',
  documents: PLANNED,
  left: [],
  values: [
    { id: 'v-day', sharedId: 'day', name: 'Date', kind: 'date', now: 'Sat, March 13, 2027' },
    { id: 'v-start', name: 'Start', kind: 'time', to: '2:00 PM' },
    {
      ...{ id: 'v-place', sharedId: 'place', name: 'Place', kind: 'text' },
      ...{ now: 'Room 1', to: 'City hall, room 2' },
    },
  ],
  answersAfter: false,
  alwaysAsks: false,
  oneAtATime: false,
}

export const documentAt = (id: string, state: WorkState): WorkDocument => ({
  ...PLANNED.find((each) => each.id === id)!,
  state,
})

/** Documents that exist, to change; a job on one stands for its file */
export const toEdit = (id: string, patch: Partial<PlannedDocument> = {}): PlannedDocument => {
  const { name, format } = PLANNED.find((each) => each.id === id)!
  return {
    id,
    how: 'edit',
    base: name,
    summary: `About ${id}`,
    name,
    format,
    from: [],
    after: [],
    ...patch,
  }
}

export const editAt = (
  id: string,
  state: WorkState,
  patch: Partial<PlannedDocument> = {},
): WorkDocument => ({ ...toEdit(id, patch), state })

export const madeAt = (id: string, seen = false): WorkDocument =>
  documentAt(id, { kind: 'done', path: PLANNED.find((each) => each.id === id)!.name, seen })

/** `documents` are all of work that is not over, unless `progress` says otherwise */
export function workOf(documents: WorkDocument[], patch: Partial<WorkSnapshot> = {}): WorkSnapshot {
  const count = (kind: WorkState['kind']) =>
    documents.filter(({ state }) => state.kind === kind).length
  return {
    plan: null,
    documents,
    progress:
      documents.length === 0
        ? null
        : {
            total: documents.length,
            done: count('done'),
            writing: count('writing'),
            waiting: count('waiting'),
            asking: count('asking'),
            stopped: count('stopped'),
          },
    dropped: 0,
    settings: DEFAULT_WORK_SETTINGS,
    ...patch,
  }
}

export function fakeWorkBridge() {
  const changed = new Set<Parameters<ProjectWorkApi['onChanged']>[0]>()
  const shown = new Set<Parameters<ProjectWorkApi['onShowWork']>[0]>()
  const nothing = () => vi.fn(async (_args: object) => undefined)
  const starts = () => vi.fn(async (_args: object): Promise<WorkStart> => ({ status: 'ok' }))
  const fake = {
    /** what `open` answers next */
    snapshot: workOf([]) as WorkSnapshot | null,
    /** what the draft of the instructions stands at, and what it may read */
    drafted: { state: 'none' } as RulesDraft,
    files: [] as DraftFile[],
    /** the rules main keeps; it knows no other */
    cards: [] as RuleCard[],
    changed: () => {
      for (const listener of changed) listener({ projectId: PROJECT.id })
    },
    show: (view: 'documents' | 'plan' | 'question', id?: string) => {
      for (const listener of shown) listener({ projectId: PROJECT.id, view, ...(id && { id }) })
    },
    open: vi.fn(async () => fake.snapshot),
    editPlan: vi.fn<ProjectWorkApi['editPlan']>(async () => ({
      plan: fake.snapshot?.plan ?? null,
    })),
    reflect: starts(),
    keepAsIs: vi.fn<ProjectWorkApi['keepAsIs']>(async () => ({ status: 'ok' })),
    start: starts(),
    resume: starts(),
    answer: starts(),
    discardPlan: nothing(),
    stop: nothing(),
    remove: nothing(),
    undoRemove: nothing(),
    setSettings: vi.fn<ProjectWorkApi['setSettings']>(async ({ settings }) => {
      const { snapshot } = fake
      if (!snapshot) throw new Error('no such project')
      fake.snapshot = { ...snapshot, settings: { ...snapshot.settings, ...settings } }
      return fake.snapshot.settings
    }),
    draftFiles: vi.fn(async () => fake.files),
    draft: vi.fn(async () => structuredClone(fake.drafted)),
    startDraft: vi.fn<ProjectWorkApi['startDraft']>(async (args) => {
      fake.drafted = { state: 'running', files: 'paths' in args ? args.paths.length : 0 }
      return { status: 'ok' }
    }),
    dropDraft: vi.fn(async () => {
      fake.drafted = { state: 'none' }
    }),
    addRules: vi.fn<ProjectWorkApi['addRules']>(async () => {
      fake.drafted = { state: 'none' }
      return { status: 'ok' }
    }),
    rules: vi.fn<ProjectWorkApi['rules']>(async ({ ids }) =>
      ids.map(
        (id) =>
          fake.cards.find((card) => card.id === id) ?? {
            ...{ id, state: 'unknown', text: '', hasAddress: false },
          },
      ),
    ),
    settleRule: vi.fn<ProjectWorkApi['settleRule']>(async ({ id, take }) => {
      fake.cards = fake.cards.map((card) =>
        card.id === id ? { ...card, state: take ? 'taken' : 'dismissed' } : card,
      )
      return { status: 'ok' }
    }),
    request: vi.fn<ProjectWorkApi['request']>(async ({ documents }) => ({
      status: 'planned',
      count: documents.length,
    })),
    proposeRule: vi.fn<ProjectWorkApi['proposeRule']>(async () => ({
      status: 'ok',
      ruleId: 'rule-1',
    })),
    question: vi.fn<ProjectWorkApi['question']>(async () => null),
    onChanged: (listener: Parameters<ProjectWorkApi['onChanged']>[0]) => {
      changed.add(listener)
      return () => changed.delete(listener)
    },
    onShowWork: (listener: Parameters<ProjectWorkApi['onShowWork']>[0]) => {
      shown.add(listener)
      return () => shown.delete(listener)
    },
  }
  return fake
}

export type FakeWorkBridge = ReturnType<typeof fakeWorkBridge>
