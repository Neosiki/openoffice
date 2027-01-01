import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type { ProposedShared } from '@genoffice/project-store/bundle-api'
import {
  PROJECT_WORK_CHANNELS,
  PROJECT_WORK_EVENTS,
  PROJECT_WORK_HOME_METHODS,
  WORK_LIMITS,
  type ProposeRuleResult,
  type RequestedDocument,
  type RequestResult,
  type WorkView,
} from '@genoffice/project-store/work-api'
import type { KbRunScopes } from '../../knowledge-base'
import { proposedItems } from '../bundle/ipc'
import { namesOtherProject, type ProjectWindow } from '../project-ipc'
import { PROJECT_SCOPE_UNKNOWN } from '../project-tools'
import type { ProjectWork } from './index'
import type { PlanEdit } from './service'
import { settingsPatch } from './settings'

/**
 * The main process's side of `PROJECT_WORK_CHANNELS`. Every request is judged by the window
 * that sent it: a project's own tab asks about its own project, home asks for the numbers, and
 * no other window asks anything. What an AI asks for names the scope of its run, never a
 * project.
 */

export const WORK_IPC_REFUSED = 'not a window of this project'
export const WORK_IPC_BAD_REQUEST = 'invalid request about the work of a project'

/** More than any message, answer or list a screen sends */
const MOST_CHARS = 200_000
const MOST_ENTRIES = 1_000
/** A screen hears of changes at most this often: a run tells of every step (tunable) */
const TELL_EVERY_MS = 60

type Method = keyof typeof PROJECT_WORK_CHANNELS
type Raw = Record<string, unknown>

export interface WorkIpcDeps {
  work(): Pick<ProjectWork, 'service' | 'rules' | 'load' | 'left'>
  /** registers one request channel; `sender` is the calling webContents id */
  handle(channel: string, handler: (sender: number, args: unknown) => unknown): void
  /** the window behind a webContents id; null for anything that is not an AI window */
  windowOf(sender: number): ProjectWindow | null
  /** sends one event; false when the window is gone */
  send(target: number, channel: string, payload: unknown): boolean
  scopes(): Pick<KbRunScopes, 'projectOf'>
  /** opens or focuses the project's tab; its page's webContents id, or null without one */
  openTab(projectId: ProjectId): number | null
}

export interface WorkIpcController {
  /** something shown of the work may be another thing now */
  changed(projectId: ProjectId): void
  /** opens the project's tab at a view of the work, once its page listens */
  show(projectId: ProjectId, view: WorkView, id?: string): void
  /** a window closed, or loads its page anew */
  forget(sender: number): void
}

const bad = (): never => {
  throw new Error(WORK_IPC_BAD_REQUEST)
}

const record = (raw: unknown): Raw =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Raw) : bad()
const text = (value: unknown): string =>
  typeof value === 'string' && value.length <= MOST_CHARS ? value : bad()
const flag = (value: unknown): boolean => (typeof value === 'boolean' ? value : bad())
const id = (value: unknown): string => (isValidProjectId(value) ? value : bad())
const maybe = <T>(value: unknown, read: (value: unknown) => T): T | undefined =>
  value === undefined ? undefined : read(value)
const list = <T>(value: unknown, read: (value: unknown) => T): T[] =>
  Array.isArray(value) && value.length <= MOST_ENTRIES ? value.map(read) : bad()

function planEdit(value: unknown): PlanEdit {
  const raw = record(value)
  if (raw.remove !== undefined) return { remove: id(raw.remove) }
  if (raw.restore === true) return { restore: true }
  if (raw.move !== undefined) return { move: text(raw.move) }
  if (raw.way !== undefined) {
    const way = record(raw.way)
    const how = way.how === 'new' || way.how === 'copy' ? way.how : bad()
    return { way: { id: id(way.id), how } }
  }
  const short = maybe(raw.short, text)
  return { value: id(raw.value), raw: text(raw.raw), ...(short !== undefined && { short }) }
}

/** What an AI asks for; a string says what is wrong, in words it can use */
function requestedDocuments(value: unknown): RequestedDocument[] | string {
  if (!Array.isArray(value)) return 'documents must be a list.'
  const texts = (each: unknown) => (each === undefined ? undefined : list(each, text))
  const documents: RequestedDocument[] = []
  // one too many is enough to say so
  for (const each of value.slice(0, WORK_LIMITS.documents + 1)) {
    try {
      const { name, format, what, from, after, how, path, summary } = record(each)
      const [sources, needed] = [texts(from), texts(after)]
      const known = {
        how: maybe(how, text),
        path: maybe(path, text),
        summary: maybe(summary, text),
      }
      documents.push({
        ...{ name: text(name), format: text(format), what: text(what) },
        ...Object.fromEntries(Object.entries(known).filter(([, value]) => value)),
        ...(sources && { from: sources }),
        ...(needed && { after: needed }),
      })
    } catch {
      return 'Each document needs a name, a format and what to write as texts; how, path and summary are texts, from and after lists of texts.'
    }
  }
  return documents
}

export function registerProjectWorkIpc(deps: WorkIpcDeps): WorkIpcController {
  /** project tabs that asked for their project, and what they show */
  const tabs = new Map<number, ProjectId>()
  /** home, once it asked for the numbers of its list */
  const homes = new Set<number>()
  /** a view a tab is asked for before its page listens */
  const waiting = new Map<number, unknown>()
  const service = () => deps.work().service
  const rules = () => deps.work().rules

  const handlers: Record<
    Exclude<Method, 'request' | 'proposeRule' | 'counts'>,
    (projectId: ProjectId, raw: Raw, sender: number) => unknown
  > = {
    open(projectId, _raw, sender) {
      tabs.set(sender, projectId)
      const view = waiting.get(sender)
      if (waiting.delete(sender)) deps.send(sender, PROJECT_WORK_EVENTS.onShowWork, view)
      return service().open(projectId)
    },
    editPlan: (projectId, raw) => service().editPlan(projectId, id(raw.planId), planEdit(raw.edit)),
    reflect: (projectId, raw) => service().reflect(projectId, text(raw.path)),
    keepAsIs: (projectId, raw) => service().keepAsIs(projectId, text(raw.path)),
    start(projectId, raw) {
      const mode = raw.mode === 'turn' || raw.mode === 'together' ? raw.mode : bad()
      return service().start(projectId, { planId: id(raw.planId), mode, ask: flag(raw.ask) })
    },
    discardPlan: (projectId) => service().discardPlan(projectId),
    stop: (projectId, raw) => service().stop(projectId, maybe(raw.id, id)),
    resume: (projectId, raw) => service().resume(projectId, maybe(raw.id, id)),
    remove: (projectId, raw) => service().remove(projectId, maybe(raw.id, id)),
    undoRemove: (projectId) => service().undoRemove(projectId),
    question: (projectId, raw) => service().question({ projectId, id: id(raw.id) }),
    answer: (projectId, raw) => service().answer(projectId, id(raw.id), raw.answer),
    setSettings: (projectId, raw) =>
      service().setSettings(projectId, settingsPatch(raw.settings) ?? bad()),
    draftFiles: (projectId) => rules().draftFiles(projectId),
    startDraft: (projectId, raw) =>
      service().startDraft(
        projectId,
        raw.paths === undefined ? { about: text(raw.about) } : { paths: list(raw.paths, text) },
      ),
    draft: (projectId) => rules().draft(projectId),
    dropDraft: (projectId) => rules().dropDraft(projectId),
    addRules: (projectId, raw) => rules().addRules(projectId, list(raw.rules, text)),
    rules: (projectId, raw) => rules().rules(projectId, list(raw.ids, id)),
    settleRule: (projectId, raw) => rules().settleRule(projectId, id(raw.id), flag(raw.take)),
  }

  const homeMethods: ReadonlySet<Method> = new Set(PROJECT_WORK_HOME_METHODS)

  /** The asking window, when it may ask for this at all */
  const windowFor = (sender: number, method: Method): ProjectWindow => {
    const win = deps.windowOf(sender)
    const may = win?.kind === 'project' || (win?.kind === 'home' && homeMethods.has(method))
    if (!win || !may) throw new Error(WORK_IPC_REFUSED)
    return win
  }

  for (const method of Object.keys(handlers) as (keyof typeof handlers)[]) {
    deps.handle(PROJECT_WORK_CHANNELS[method], async (sender, args) => {
      const win = windowFor(sender, method)
      const raw = record(args)
      const projectId = id(raw.projectId)
      if (namesOtherProject(win, projectId)) throw new Error(WORK_IPC_REFUSED)
      await deps.work().load()
      return handlers[method](projectId, raw, sender)
    })
  }

  /** The project of the run an AI asks from: only the tab that opened the scope holds it */
  const ofRun = (sender: number, method: Method, args: unknown) => {
    const win = windowFor(sender, method)
    const raw = record(args)
    let projectId: ProjectId | null = null
    try {
      if (raw.scope !== undefined) projectId = deps.scopes().projectOf(sender, raw)
    } catch {
      projectId = null
    }
    if (!projectId || namesOtherProject(win, projectId)) throw new Error(PROJECT_SCOPE_UNKNOWN)
    return { projectId, raw, scope: raw.scope as string }
  }

  deps.handle(PROJECT_WORK_CHANNELS.request, async (sender, args): Promise<RequestResult> => {
    const { projectId, raw, scope } = ofRun(sender, 'request', args)
    const [chatId, said] = [id(raw.chatId), text(raw.said)]
    const documents = requestedDocuments(raw.documents)
    if (typeof documents === 'string') return { status: 'invalid', why: documents }
    const values: ProposedShared[] | string =
      raw.values === undefined ? [] : proposedItems(raw.values)
    if (typeof values === 'string') return { status: 'invalid', why: values }
    const answer = maybe(raw.answer, text)?.trim().slice(0, WORK_LIMITS.whatChars)
    await deps.work().load()
    return service().request({
      ...{ window: sender, scope, projectId, chatId, said, documents, values },
      ...(answer && { answer }),
    })
  })

  deps.handle(PROJECT_WORK_CHANNELS.proposeRule, (sender, args): Promise<ProposeRuleResult> => {
    const { projectId, raw } = ofRun(sender, 'proposeRule', args)
    return rules().proposeRule(projectId, text(raw.rule))
  })

  deps.handle(PROJECT_WORK_CHANNELS.counts, async (sender) => {
    const win = windowFor(sender, 'counts')
    await deps.work().load()
    if (win.kind === 'home') homes.add(sender)
    const counts = Object.entries(service().counts())
    return Object.fromEntries(counts.filter(([projectId]) => !namesOtherProject(win, projectId)))
  })

  const forget = (sender: number): void => {
    homes.delete(sender)
    waiting.delete(sender)
    const projectId = tabs.get(sender)
    if (projectId === undefined) return
    tabs.delete(sender)
    if (![...tabs.values()].includes(projectId)) deps.work().left(projectId)
  }

  const untold = new Map<ProjectId, ReturnType<typeof setTimeout>>()
  const tell = (projectId: ProjectId): void => {
    untold.delete(projectId)
    const showing = [...tabs].flatMap(([sender, shown]) => (shown === projectId ? [sender] : []))
    for (const target of [...showing, ...homes]) {
      if (!deps.send(target, PROJECT_WORK_EVENTS.onChanged, { projectId })) forget(target)
    }
  }

  return {
    changed(projectId) {
      if (untold.has(projectId)) return
      const timer = setTimeout(() => tell(projectId), TELL_EVERY_MS)
      timer.unref?.()
      untold.set(projectId, timer)
    },
    show(projectId, view, documentId) {
      const target = deps.openTab(projectId)
      if (target === null) return
      const event = { projectId, view, ...(documentId !== undefined && { id: documentId }) }
      if (!tabs.has(target)) waiting.set(target, event)
      else if (!deps.send(target, PROJECT_WORK_EVENTS.onShowWork, event)) forget(target)
    },
    forget,
  }
}
