import { access, constants, stat } from 'node:fs/promises'
import { fitAnswer, type QuestionCardAnswer, type QuestionSurfaceView } from '@genoffice/agent-core'
import type { ProjectChatRef, ProjectId } from '@genoffice/project-store'
import type { BundleDone, ProposedShared } from '@genoffice/project-store/bundle-api'
import type {
  CannotChange,
  RequestedDocument,
  RequestResult,
  WorkAi,
  WorkCounts,
  WorkMode,
  WorkPlan,
  WorkQuestion,
  WorkSettings,
  WorkSnapshot,
  WorkStart,
} from '@genoffice/project-store/work-api'
import type { ProjectGuide } from '../project-guide'
import {
  aiGate,
  alwaysAsks,
  connectionOf,
  isTurnedOff,
  talkAiOf,
  writeAiOf,
  type AiGate,
  type AiNow,
} from './ai'
import type { WorkBoard } from './board'
import type { WorkConversation } from './conversation'
import type { DriveMarks } from './drive-marks'
import { samePath } from './line'
import { lookedAtAgain, withCannot, withWay } from './plan-edits'
import type { WorkQueue } from './queue'
import type { AskedDocument, AskedWork, StoredPlan } from './records'
import { checkRequest, type RequestDeps } from './request'
import type { ProjectRules } from './rules'
import type { WorkSettingsStore } from './settings'
import type { Sources } from './sources'
import type { TakenUp } from './taken-up'
import type { WorkValues } from './values'

/**
 * What the project's tab and home ask of the work (see `ProjectWorkApi`). Every argument was
 * checked by the caller (`ipc.ts`). Work begins here on three ways only: a request of the run
 * that answers the person's message, [Start], and [Go on] or an answer.
 */

export interface ServiceDeps {
  guide: Pick<ProjectGuide, 'projectRoot' | 'isUnwritable' | 'aiVisibility'>
  board: WorkBoard
  queue: WorkQueue
  values: WorkValues
  conversation: Pick<WorkConversation, 'isThere'>
  marks: Pick<DriveMarks, 'hasChat' | 'markChat'>
  settings: WorkSettingsStore
  rules: ProjectRules
  request: RequestDeps
  sources: Pick<Sources, 'stale' | 'keepAsIs'>
  /** The one document of a plan that brings a `stale` one up to date; null when it is not */
  reflection(projectId: ProjectId, path: string): Promise<(AskedDocument & { base: string }) | null>
  takenUp: Pick<TakenUp, 'start' | 'waiting' | 'takenOff' | 'back'>
  /** Makes a reference document one the person makes */
  toMade(projectId: ProjectId, path: string): Promise<BundleDone>
  ai(): AiNow
  /** The window has Drive content */
  windowHoldsDrive(window: number): boolean
  log(message: string, error?: unknown): void
}

export interface WorkRequest {
  /** The window that asks, and the run scope it asked with */
  window: number
  scope: string
  projectId: ProjectId
  chatId: string
  said: string
  documents: readonly RequestedDocument[]
  values: readonly ProposedShared[]
  answer?: string
}

export type PlanEdit =
  | { remove: string }
  | { restore: true }
  | { value: string; raw: string; short?: string }
  | { way: { id: string; how: 'new' | 'copy' } }
  /** A path */
  | { move: string }

interface EditedPlan {
  plan: WorkPlan | null
  invalid?: true
  gone?: true
  failed?: true
}

interface Renewal {
  /** Something changed since it began to look */
  isAskedAgain: boolean
  done: Promise<void>
}

/** Scopes whose one request was taken are remembered for so many runs */
const SCOPES_KEPT = 200

const invalid = (why: string) => ({ status: 'invalid', why }) as const

export class WorkService {
  /** Run scopes that handed over documents already, or are doing so */
  private readonly handedOver = new Set<string>()
  /** Requests, plans and starts of one project go one after another */
  private readonly turns = new Map<ProjectId, Promise<unknown>>()
  /** Plans that are made to follow a change */
  private readonly renewals = new Map<ProjectId, Renewal>()
  /** What a draft of the instructions was begun with */
  private readonly drafts = new Map<ProjectId, WorkAi>()

  constructor(private readonly deps: ServiceDeps) {}

  // ────────────────────────── looking ──────────────────────────

  /** null: the project is not on the list */
  open(projectId: ProjectId): WorkSnapshot | null {
    if (!this.isListed(projectId)) return null
    const stale = this.staleOf(projectId)
    return { ...this.deps.queue.snapshot(projectId), ...(stale.length > 0 && { stale }) }
  }

  /** Without those that are being changed: what comes of it is not known yet */
  private staleOf(projectId: ProjectId): NonNullable<WorkSnapshot['stale']> {
    const jobs = this.deps.board.record(projectId).orders.flatMap((order) => order.jobs)
    const isChanging = (path: string) =>
      jobs.some(
        ({ how, base, state }) =>
          how === 'edit' && base !== undefined && samePath(base, path) && state.kind !== 'done',
      )
    return this.deps.sources.stale(projectId).filter(({ path }) => !isChanging(path))
  }

  counts(): Record<ProjectId, WorkCounts> {
    const counts = Object.entries(this.deps.board.counts())
    return Object.fromEntries(counts.filter(([projectId]) => this.isListed(projectId)))
  }

  question({ projectId, id }: { projectId: ProjectId; id: string }): WorkQuestion | null {
    const job = this.deps.board.find(projectId, id)?.job
    return job?.state.kind === 'asking' && job.question
      ? { name: job.name, view: job.question }
      : null
  }

  /** The conversation the project's tab opens with; null for a new one */
  async firstChat(projectId: ProjectId): Promise<ProjectId | null> {
    const chatId = this.deps.board.latestChat(projectId)
    return chatId && (await this.deps.conversation.isThere({ projectId, chatId })) ? chatId : null
  }

  // ────────────────────────── what the AI hands over ──────────────────────────

  async request(request: WorkRequest): Promise<RequestResult> {
    const { scope, projectId } = request
    if (this.handedOver.has(scope)) {
      return invalid(
        'Documents were handed over for this message already. Hand over others only when the person asks again.',
      )
    }
    this.handedOver.add(scope)
    let result: RequestResult | null = null
    try {
      result = await this.inTurn(projectId, () => this.take(request))
      return result
    } finally {
      if (result?.status === 'invalid' || !result) this.handedOver.delete(scope)
      for (const oldest of this.handedOver) {
        if (this.handedOver.size <= SCOPES_KEPT) break
        this.handedOver.delete(oldest)
      }
    }
  }

  private async take(request: WorkRequest): Promise<RequestResult> {
    const { projectId, chatId, said, answer } = request
    const { board, guide, queue, settings, values } = this.deps
    const problem = await this.folderProblem(projectId)
    if (problem === 'missing') return invalid('The folder of the project is not there.')
    if (problem) return invalid('The app cannot write into the folder of the project.')
    const visibility = await guide.aiVisibility(projectId)
    if (!visibility) return invalid('The folder of the project is not there.')
    const checked = await checkRequest(request.documents, visibility, this.deps.request)
    if (checked.status !== 'ok') return checked
    const { documents, cannot } = checked
    const hasValues = request.values.length > 0
    const read = hasValues
      ? await values.read(projectId, request.values)
      : ({ status: 'ok', items: [], answers: [] } as const)
    if (read.status !== 'ok') return read

    const drive = await this.chatHoldsDrive(request.window, { projectId, chatId })
    const work: AskedWork = {
      ...{ chatId, said, documents: [...documents] },
      ...(answer && { answer }),
      ...(drive && { drive: true as const }),
    }
    const { ask } = settings.of(projectId)
    const gate = this.gateToWrite(projectId)
    // what changes a document that exists, or cannot be done, the person sees first in any case
    const isPlanned =
      cannot.length > 0 ||
      documents.some(({ how }) => how === 'edit') ||
      (ask && (documents.length > 1 || hasValues))
    const count = documents.length
    // what is in the way of a start is shown to the person where they press it
    if (isPlanned || gate.status !== 'ok' || alwaysAsks(gate.ai)) {
      await board.propose(projectId, {
        ...work,
        ...(cannot.length > 0 && { cannot }),
        values: await values.forPlan(projectId, read.items),
        ...this.planFlags(projectId),
      })
      const told = cannot.map(({ path, how, why }) => ({ path, how, why }))
      return { status: 'planned', count, ...(told.length > 0 && { cannot: told }) }
    }
    const card = hasValues ? await values.propose(projectId, request.values) : null
    if (card && card.status !== 'ok') return card
    await queue.start(projectId, work, { values: values.toldAtOnce(read.items), ai: gate.ai })
    return { status: 'started', count, ...(card && { proposalId: card.proposalId }) }
  }

  /** What was read in the chat is in what the AI asks for now */
  private async chatHoldsDrive(window: number, ref: ProjectChatRef): Promise<boolean> {
    const { marks, windowHoldsDrive } = this.deps
    if (marks.hasChat(ref)) return true
    if (!windowHoldsDrive(window)) return false
    await marks.markChat(ref)
    return true
  }

  // ────────────────────────── the plan ──────────────────────────

  editPlan(projectId: ProjectId, planId: string, edit: PlanEdit): Promise<EditedPlan> {
    return this.inTurn(projectId, async () => {
      const { board, values } = this.deps
      const plan = this.planOf(projectId, planId)
      if (!plan) return { plan: null }
      if ('restore' in edit) await board.putBack(projectId, planId)
      else if ('remove' in edit) await board.takeOff(projectId, planId, edit.remove)
      else if ('way' in edit) {
        const { id, how } = edit.way
        if (!plan.documents.some((one) => one.id === id && one.how !== 'edit' && one.base)) {
          return { plan: this.shownPlan(projectId), gone: true }
        }
        await board.editPlan(projectId, planId, (now) => withWay(now, id, how))
      } else if ('move' in edit) {
        const problem = await this.moveUp(projectId, plan, edit.move)
        return { plan: this.shownPlan(projectId), ...problem }
      } else {
        const value = plan.values.find(({ id }) => id === edit.value)
        if (!value) return { plan: this.shownPlan(projectId), gone: true }
        const next = values.edited(value, edit.raw, edit.short)
        if (!next) return { plan: this.shownPlan(projectId), invalid: true }
        await board.setValue(projectId, planId, next)
        if (next.to === undefined) void this.renewPlan(projectId)
      }
      return { plan: this.shownPlan(projectId) }
    })
  }

  /** A reference document that was to be changed becomes one the person makes, and is looked at again */
  private async moveUp(
    projectId: ProjectId,
    plan: StoredPlan,
    path: string,
  ): Promise<{ gone?: true; failed?: true }> {
    const { board, toMade } = this.deps
    const entry = plan.cannot?.find((one) => one.path === path && one.why === 'reference')
    if (!entry) return { gone: true }
    if ((await toMade(projectId, path)).status !== 'ok') return { failed: true }
    const why = await this.whyNot(projectId, path, entry.how)
    await board.editPlan(projectId, plan.id, (now) => lookedAtAgain(now, entry.id, why))
    return {}
  }

  private async whyNot(
    projectId: ProjectId,
    path: string,
    how: 'edit' | 'copy',
  ): Promise<CannotChange | null> {
    const root = this.deps.guide.projectRoot(projectId)
    return root === null ? 'gone' : this.deps.request.mayChange(root, path, how)
  }

  /** The documents that could be changed when the plan was made and cannot be now */
  private async cannotNow(
    projectId: ProjectId,
    { documents, off }: StoredPlan,
  ): Promise<Map<string, CannotChange>> {
    const found = new Map<string, CannotChange>()
    for (const { id, how, base } of documents) {
      if (off.includes(id) || base === undefined || (how !== 'edit' && how !== 'copy')) continue
      const why = await this.whyNot(projectId, base, how)
      if (why) found.set(id, why)
    }
    return found
  }

  /** A plan that brings what is different in its sources into the document. It takes the place of any other */
  reflect(projectId: ProjectId, path: string): Promise<WorkStart> {
    return this.inTurn(projectId, async () => {
      const problem = await this.folderProblem(projectId)
      if (problem) return { status: problem }
      const document = await this.deps.reflection(projectId, path)
      if (!document) return { status: 'gone' }
      const { id, base } = document
      const why = await this.whyNot(projectId, base, 'edit')
      const cannot = why && [{ id, path: base, how: 'edit' as const, why, document }]
      await this.deps.board.propose(projectId, {
        // no message of the person's is behind it
        ...{ chatId: (await this.firstChat(projectId)) ?? '', said: '', values: [] },
        documents: cannot ? [] : [document],
        ...(cannot && { cannot }),
        ...this.planFlags(projectId),
      })
      return { status: 'ok' }
    })
  }

  async keepAsIs(projectId: ProjectId, path: string): Promise<BundleDone> {
    if (!this.isListed(projectId)) return { status: 'missing' }
    await this.deps.sources.keepAsIs(projectId, path)
    return { status: 'ok' }
  }

  start(
    projectId: ProjectId,
    { planId, mode, ask }: { planId: string; mode: WorkMode; ask: boolean },
  ): Promise<WorkStart> {
    return this.inTurn(projectId, async () => {
      const { board, queue, settings, values } = this.deps
      const plan = this.planOf(projectId, planId)
      if (!plan || plan.documents.every(({ id }) => plan.off.includes(id))) {
        return { status: 'gone' }
      }
      const gate = await this.mayWrite(projectId)
      if (gate.status !== 'ok') return gate
      const changes = values.changes(plan.values)
      if ('invalid' in changes) return { status: 'invalid', value: changes.invalid }
      // the person has seen another plan than this: they start what is left themselves
      const cannot = await this.cannotNow(projectId, plan)
      if (cannot.size > 0) {
        await board.editPlan(projectId, planId, (now) => withCannot(now, cannot))
        return { status: 'changed' }
      }
      // the switch is not shown with a connection that always asks
      settings.change(projectId, { mode, ...(!alwaysAsks(gate.ai) && { ask }) })
      const { status } = await values.take(projectId, changes.items)
      if (status !== 'ok') return { status: status === 'missing' ? 'missing' : 'unwritable' }
      const told = await values.told(projectId, changes.items, plan.values)
      const asked = plan.documents.filter(({ id }) => !plan.off.includes(id))
      const takenUp = await this.deps.takenUp.start(projectId, asked)
      if (!takenUp) return { status: 'unwritable' }
      const options = { values: told, ai: gate.ai, takenUp }
      const isStarted = await queue.startPlan(projectId, planId, options)
      // what the work did to them before is no news any more
      for (const { how, base } of isStarted ? asked : []) {
        if (how === 'edit' && base !== undefined) await board.seen(projectId, base)
      }
      return { status: isStarted ? 'ok' : 'gone' }
    })
  }

  discardPlan(projectId: ProjectId): Promise<void> {
    return this.inTurn(projectId, () => this.deps.board.discardPlan(projectId))
  }

  /** The shared content, the settings or the connections changed under a plan that waits */
  renewPlan(projectId: ProjectId): Promise<void> {
    const going = this.renewals.get(projectId)
    if (going) {
      going.isAskedAgain = true
      return going.done
    }
    const renewal: Renewal = { isAskedAgain: false, done: Promise.resolve() }
    this.renewals.set(projectId, renewal)
    renewal.done = this.renew(projectId, renewal)
      .catch((error: unknown) => this.deps.log('[work] a plan could not follow a change', error))
      .finally(() => this.renewals.delete(projectId))
    return renewal.done
  }

  /**
   * What an AI may know of the shared content can take seconds to say, so nobody's turn waits for
   * it: a press on [Start] would. A plan that changed meanwhile is looked at anew
   */
  private async renew(projectId: ProjectId, renewal: Renewal): Promise<void> {
    const { board, values } = this.deps
    do {
      renewal.isAskedAgain = false
      const { plan } = board.record(projectId)
      if (!plan) return
      const renewed = await values.renewed(projectId, plan.values)
      await this.inTurn(projectId, async () => {
        if (board.record(projectId).plan !== plan) renewal.isAskedAgain = true
        else {
          const change = { values: renewed, ...this.planFlags(projectId) }
          await board.renewPlan(projectId, plan.id, change)
        }
      })
    } while (renewal.isAskedAgain)
  }

  private planOf(projectId: ProjectId, planId: string): StoredPlan | null {
    const { plan } = this.deps.board.record(projectId)
    return plan?.id === planId ? plan : null
  }

  private shownPlan(projectId: ProjectId): WorkPlan | null {
    return this.deps.queue.snapshot(projectId).plan
  }

  private planFlags(projectId: ProjectId): Pick<StoredPlan, 'alwaysAsks' | 'oneAtATime'> {
    const now = this.deps.ai()
    const gate = aiGate(now, writeAiOf(this.deps.settings.of(projectId)))
    const ai = gate.status === 'ok' ? gate.ai : writeAiOf(this.deps.settings.of(projectId))
    return { alwaysAsks: alwaysAsks(ai), oneAtATime: connectionOf(now, ai)?.single ?? false }
  }

  // ────────────────────────── the documents ──────────────────────────

  stop(projectId: ProjectId, id?: string): Promise<void> {
    return this.deps.queue.stop({ why: 'person' }, { projectId, ...(id !== undefined && { id }) })
  }

  async resume(projectId: ProjectId, id?: string): Promise<WorkStart> {
    const stopped = this.deps.queue.stopped(projectId, id)
    if (stopped.some(({ ready }) => ready)) {
      // what is made only has to get into its document: that needs no AI
      const problem = await this.folderProblem(projectId)
      if (problem) return { status: problem }
      await this.deps.queue.resumeReady(projectId, id)
      if (stopped.every(({ ready }) => ready)) return { status: 'ok' }
    }
    const gate = await this.mayWrite(projectId)
    if (gate.status !== 'ok') return gate
    const isResumed = await this.deps.queue.resume(projectId, id, gate.ai)
    return { status: isResumed ? 'ok' : 'gone' }
  }

  async remove(projectId: ProjectId, id?: string): Promise<void> {
    const { queue, takenUp } = this.deps
    const before = takenUp.waiting(projectId)
    await queue.remove(projectId, id)
    await takenUp.takenOff(projectId, before)
  }

  async undoRemove(projectId: ProjectId): Promise<void> {
    await this.deps.takenUp.back(projectId)
    await this.deps.queue.undoRemove(projectId)
  }

  async answer(projectId: ProjectId, id: string, given: unknown): Promise<WorkStart> {
    const { board, queue } = this.deps
    const job = board.find(projectId, id)?.job
    if (job?.state.kind !== 'asking' || !job.question) return { status: 'gone' }
    const answer = answerOf(job.question, given)
    // a run that waited goes on as it is; one that is gone begins anew, with a gate of its own
    const gate = queue.mayAnswer(id) ? null : await this.mayWrite(projectId)
    if (gate && gate.status !== 'ok') return gate
    const isTaken = await queue.answer(projectId, id, answer, gate?.ai)
    return { status: isTaken ? 'ok' : 'gone' }
  }

  // ────────────────────────── settings ──────────────────────────

  settingsOf(projectId: ProjectId): WorkSettings {
    return this.deps.settings.of(projectId)
  }

  setSettings(projectId: ProjectId, patch: Partial<WorkSettings>): WorkSettings {
    const next = this.deps.settings.change(projectId, patch)
    this.deps.queue.look()
    this.deps.board.tell(projectId)
    void this.renewPlan(projectId)
    return next
  }

  // ────────────────────────── the instructions ──────────────────────────

  async startDraft(
    projectId: ProjectId,
    from: { paths: readonly string[] } | { about: string },
  ): Promise<WorkStart> {
    const problem = await this.folderProblem(projectId)
    if (problem) return { status: problem }
    const gate = aiGate(this.deps.ai(), talkAiOf(this.deps.settings.of(projectId)))
    if (gate.status !== 'ok') return gate
    if (this.deps.rules.draft(projectId).state !== 'running') this.drafts.set(projectId, gate.ai)
    return this.deps.rules.startDraft(projectId, from)
  }

  /** What the draft that is being written goes to; set before it begins */
  draftAi(projectId: ProjectId): WorkAi | null {
    return this.drafts.get(projectId) ?? null
  }

  /** Nothing goes on with a program that was turned off */
  dropTurnedOffDrafts(): void {
    for (const [projectId, ai] of this.drafts) {
      const isRunning = this.deps.rules.draft(projectId).state === 'running'
      if (isRunning && isTurnedOff(this.deps.ai(), ai)) void this.deps.rules.dropDraft(projectId)
    }
  }

  // ────────────────────────── the way in ──────────────────────────

  private gateToWrite(projectId: ProjectId): AiGate {
    return aiGate(this.deps.ai(), writeAiOf(this.deps.settings.of(projectId)))
  }

  private async mayWrite(
    projectId: ProjectId,
  ): Promise<AiGate | { status: 'missing' | 'unwritable' }> {
    const gate = this.gateToWrite(projectId)
    if (gate.status !== 'ok') return gate
    const problem = await this.folderProblem(projectId)
    return problem ? { status: problem } : gate
  }

  private async folderProblem(projectId: ProjectId): Promise<'missing' | 'unwritable' | null> {
    const { board, guide } = this.deps
    const root = guide.projectRoot(projectId)
    if (root === null) return 'missing'
    try {
      if (!(await stat(root)).isDirectory()) return 'missing'
    } catch {
      return 'missing'
    }
    if (guide.isUnwritable(projectId) || board.isLocked(projectId)) return 'unwritable'
    return access(root, constants.W_OK).then(
      () => null,
      () => 'unwritable' as const,
    )
  }

  private isListed(projectId: ProjectId): boolean {
    return this.deps.guide.projectRoot(projectId) !== null
  }

  private inTurn<T>(projectId: ProjectId, task: () => Promise<T>): Promise<T> {
    const before = this.turns.get(projectId) ?? Promise.resolve()
    const turn = before.then(task, task)
    this.turns.set(projectId, turn)
    const forget = () => {
      if (this.turns.get(projectId) === turn) this.turns.delete(projectId)
    }
    turn.then(forget, forget)
    return turn
  }
}

/** What the person filled in, as the questions take it; the rest stays open */
function answerOf(view: QuestionSurfaceView, given: unknown): QuestionCardAnswer {
  const { kind, answers } = (given && typeof given === 'object' ? given : {}) as {
    kind?: unknown
    answers?: unknown
  }
  if (kind !== 'submit' || !answers || typeof answers !== 'object') return { kind: 'skip' }
  const fitting = view.inputs.flatMap((input) => {
    if (!Object.hasOwn(answers, input.id)) return []
    const value = fitAnswer(input, (answers as Record<string, unknown>)[input.id])
    return value === undefined ? [] : [[input.id, value] as const]
  })
  return { kind: 'submit', answers: Object.fromEntries(fitting), decideForMe: [] }
}
