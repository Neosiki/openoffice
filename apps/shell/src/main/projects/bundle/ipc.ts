import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import {
  PROJECT_BUNDLE_CHANNELS,
  PROJECT_BUNDLE_EVENTS,
  PROJECT_BUNDLE_HOME_METHODS,
  SHARED_LIMITS,
  type BundleDone,
  type DocumentRole,
  type ProposedShared,
  type SharedInput,
  type SharedKind,
  type WorkspaceView,
} from '@genoffice/project-store/bundle-api'
import type { KbRunScopes } from '../../knowledge-base'
import { namesOtherProject, type ProjectWindow } from '../project-ipc'
import { PROJECT_SCOPE_UNKNOWN } from '../project-tools'
import { bundlePath } from './file'
import type { BundleService } from './service'

/**
 * The main process's side of `PROJECT_BUNDLE_CHANNELS`. Every request is judged by the window
 * that sent it: a project's own tab may ask everything about its project, home may ask for the
 * numbers of its list and open a tab, and no other window may ask anything. A window names a
 * project, documents by the paths it was given and places by ids; every one of them is checked
 * here, and what a path stands for on disk is found out by the service.
 */

export const BUNDLE_IPC_REFUSED = 'not a window of this project'
export const BUNDLE_IPC_BAD_REQUEST = 'invalid linked documents request'

/** More than any screen sends at once */
const MOST_ENTRIES = 100_000
const MOST_CHARS = 10_000

type Method = keyof typeof PROJECT_BUNDLE_CHANNELS
type Raw = Record<string, unknown>

export interface BundleIpcDeps {
  service: () => BundleService
  /** registers one request channel; `sender` is the calling webContents id */
  handle(channel: string, handler: (sender: number, args: unknown) => unknown): void
  /** the window behind a webContents id; null for anything that is not an AI window */
  windowOf(sender: number): ProjectWindow | null
  /** sends one event; false when the window is gone */
  send(target: number, channel: string, payload: unknown): boolean
  /** a project's tab asked for its project: from now on it hears what it is asked to show */
  listens(sender: number): void
  /** the run scopes of the project tools: a proposal names one and no project */
  scopes: () => Pick<KbRunScopes, 'projectOf'>
}

export interface BundleIpcController {
  /** the project changed: its tab and home may ask again */
  changed(projectId: ProjectId): void
  /** a window closed, or loads its page anew */
  forget(sender: number): void
}

const bad = (): never => {
  throw new Error(BUNDLE_IPC_BAD_REQUEST)
}

const record = (raw: unknown): Raw =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Raw) : bad()

const text = (value: unknown): string =>
  typeof value === 'string' && value.length <= MOST_CHARS ? value : bad()

const maybe = <T>(value: unknown, read: (value: unknown) => T): T | undefined =>
  value === undefined ? undefined : read(value)

const flag = (value: unknown): boolean => (typeof value === 'boolean' ? value : bad())

const id = (value: unknown): string => (isValidProjectId(value) ? value : bad())

const path = (value: unknown): string => bundlePath(value) ?? bad()

const list = <T>(value: unknown, read: (value: unknown) => T): T[] =>
  Array.isArray(value) && value.length <= MOST_ENTRIES ? value.map(read) : bad()

const oneOf =
  <T extends string>(...allowed: readonly T[]) =>
  (value: unknown): T =>
    allowed.find((each) => each === value) ?? bad()

const kind = oneOf<SharedKind>('date', 'time', 'amount', 'text')
const role = oneOf<DocumentRole>('made', 'reference')
const view = oneOf<WorkspaceView>('documents', 'align', 'settings')

/** Without the keys that were not given */
const given = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)) as T

function sharedInput(value: unknown): SharedInput {
  const raw = record(value)
  return given({
    id: maybe(raw.id, id),
    kind: kind(raw.kind),
    name: text(raw.name),
    raw: text(raw.raw),
    currency: maybe(raw.currency, text),
    short: maybe(raw.short, text),
    ai: maybe(raw.ai, flag),
  })
}

/** Goes back to the AI: what is wrong with its request, in words it can use */
export function proposedItems(value: unknown): ProposedShared[] | string {
  if (!Array.isArray(value)) return 'The changes must be a list.'
  // one too many is enough to say so
  const items = value.slice(0, SHARED_LIMITS.proposed + 1)
  const out: ProposedShared[] = []
  for (const item of items) {
    try {
      const raw = record(item)
      const amount = raw.kind === 'amount' && typeof raw.raw === 'number'
      out.push(
        given({
          id: maybe(raw.id ?? undefined, text),
          name: maybe(raw.name ?? undefined, text),
          kind: kind(raw.kind),
          raw: amount ? String(raw.raw) : text(raw.raw),
          currency: maybe(raw.currency ?? undefined, text),
          short: maybe(raw.short ?? undefined, text),
          from: maybe(raw.from ?? undefined, text),
        }),
      )
    } catch {
      return (
        'Each change needs a name, a kind (date, time, amount or text) and the new value ' +
        'as a text.'
      )
    }
  }
  return out
}

function accepted(value: unknown): { accept: number[] } | 'dismiss' {
  if (value === 'dismiss') return value
  const index = (each: unknown) => (Number.isSafeInteger(each) ? (each as number) : bad())
  return { accept: list(record(value).accept, index) }
}

export function registerProjectBundleIpc(deps: BundleIpcDeps): BundleIpcController {
  /** project tabs that asked for their project, and what they show */
  const tabs = new Map<number, ProjectId>()
  /** home, once it asked for the numbers of its list */
  const homes = new Set<number>()
  const service = deps.service

  const handlers: Record<
    Exclude<Method, 'propose' | 'lastCounts' | 'openWorkspace'>,
    (projectId: ProjectId, raw: Raw, sender: number) => unknown
  > = {
    open(projectId, _raw, sender) {
      tabs.set(sender, projectId)
      deps.listens(sender)
      return service().open(projectId)
    },
    saveShared: (projectId, raw) => service().saveShared(projectId, sharedInput(raw.shared)),
    setWas: (projectId, raw) =>
      service().setWas(projectId, id(raw.id), text(raw.raw), maybe(raw.currency, text)),
    setShort: (projectId, raw) => service().setShort(projectId, id(raw.id), text(raw.short)),
    removeShared: (projectId, raw) => service().removeShared(projectId, id(raw.id)),
    unlinkShared: (projectId, raw) => service().unlinkShared(projectId, id(raw.id)),
    acceptLinked: (projectId, raw) => service().acceptLinked(projectId, id(raw.id)),
    suggestions: (projectId) => service().suggestions(projectId),
    addSuggestions: (projectId, raw) =>
      service().addSuggestions(
        projectId,
        list(raw.items, (value) => {
          const item = record(value)
          return { key: text(item.key), name: text(item.name), link: flag(item.link) }
        }),
      ),
    dismissSuggestion: (projectId, raw) => service().dismissSuggestion(projectId, text(raw.key)),
    pickable: (projectId) => service().pickable(projectId),
    setRoles: (projectId, raw) =>
      service().setRoles(
        projectId,
        list(raw.documents, (value) => {
          const document = record(value)
          return { path: path(document.path), role: role(document.role) }
        }),
      ),
    seenMove: (projectId, raw) => service().seenMove(projectId, path(raw.path)),
    preview: (projectId, raw) =>
      service().preview(
        projectId,
        given({
          shared: maybe(raw.shared, (value) => list(value, id)),
          path: maybe(raw.path, path),
        }),
      ),
    apply: (projectId, raw) =>
      service().apply(projectId, id(raw.previewId), list(raw.placeIds, id)),
    keep: (projectId, raw) => service().keep(projectId, id(raw.previewId), list(raw.placeIds, id)),
    forgetKept: (projectId, raw) =>
      service().forgetKept(
        projectId,
        given({ shared: maybe(raw.shared, id), path: maybe(raw.path, path) }),
      ),
    answerDiffers: (projectId, raw) =>
      service().answerDiffers(projectId, path(raw.path), oneOf('align', 'keep')(raw.answer)),
    changes: (projectId, raw) => service().changes(projectId, path(raw.path)),
    confirmChanges: (projectId, raw) => service().confirmChanges(projectId, path(raw.path)),
    takeLeft: (projectId, raw) =>
      service().takeLeft(projectId, path(raw.path), id(raw.run), id(raw.left)),
    revert: (projectId, raw) => service().revert(projectId, path(raw.path), flag(raw.force)),
    undoRevert: (projectId, raw) =>
      service().undoRevert(projectId, path(raw.path), flag(raw.force)),
    exportCopy: (projectId, raw) => service().exportCopy(projectId, path(raw.path)),
    proposals: (projectId, raw) => service().proposals(projectId, list(raw.ids, id)),
    settleProposal: (projectId, raw) =>
      service().settleProposal(projectId, id(raw.id), accepted(raw.answer)),
    openDocument: (projectId, raw) => service().openDocument(projectId, path(raw.path)),
  }

  const homeMethods: ReadonlySet<Method> = new Set(PROJECT_BUNDLE_HOME_METHODS)

  /** The asking window, when it may ask for this at all */
  const windowFor = (sender: number, method: Method): ProjectWindow => {
    const win = deps.windowOf(sender)
    const may = win?.kind === 'project' || (win?.kind === 'home' && homeMethods.has(method))
    if (!win || !may) throw new Error(BUNDLE_IPC_REFUSED)
    return win
  }

  const projectFor = (sender: number, method: Method, raw: unknown): ProjectId => {
    const win = windowFor(sender, method)
    const projectId = id(record(raw).projectId)
    if (namesOtherProject(win, projectId)) throw new Error(BUNDLE_IPC_REFUSED)
    return projectId
  }

  for (const method of Object.keys(handlers) as (keyof typeof handlers)[]) {
    deps.handle(PROJECT_BUNDLE_CHANNELS[method], (sender, raw) => {
      const projectId = projectFor(sender, method, raw)
      return handlers[method](projectId, record(raw), sender)
    })
  }

  deps.handle(PROJECT_BUNDLE_CHANNELS.propose, (sender, raw) => {
    const win = windowFor(sender, 'propose')
    let projectId: ProjectId | null = null
    try {
      const args = record(raw)
      // the project comes from the run scope this window holds, never from the request
      if (args.scope !== undefined) projectId = deps.scopes().projectOf(sender, args)
    } catch {
      projectId = null
    }
    if (!projectId || namesOtherProject(win, projectId)) throw new Error(PROJECT_SCOPE_UNKNOWN)
    const items = proposedItems(record(raw).items)
    if (typeof items === 'string') return { status: 'invalid', why: items }
    return service().propose(projectId, items)
  })

  deps.handle(PROJECT_BUNDLE_CHANNELS.lastCounts, (sender) => {
    const win = windowFor(sender, 'lastCounts')
    const counts = service().lastCounts()
    if (win.kind === 'home') {
      homes.add(sender)
      return counts
    }
    return Object.fromEntries(
      Object.entries(counts).filter(([projectId]) => !namesOtherProject(win, projectId)),
    )
  })

  deps.handle(PROJECT_BUNDLE_CHANNELS.openWorkspace, (sender, raw): BundleDone => {
    const projectId = projectFor(sender, 'openWorkspace', raw)
    return service().openWorkspace(projectId, maybe(record(raw).view, view))
  })

  const forget = (sender: number): void => {
    homes.delete(sender)
    const projectId = tabs.get(sender)
    if (projectId === undefined) return
    tabs.delete(sender)
    if (![...tabs.values()].includes(projectId)) service().left(projectId)
  }

  return {
    changed(projectId) {
      const asking = [...tabs].flatMap(([sender, shown]) => (shown === projectId ? [sender] : []))
      for (const target of [...asking, ...homes]) {
        if (!deps.send(target, PROJECT_BUNDLE_EVENTS.onChanged, { projectId })) forget(target)
      }
    },
    forget,
  }
}
