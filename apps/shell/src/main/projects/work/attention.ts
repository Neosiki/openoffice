import { productName, type Lang } from '@genoffice/i18n'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkSettings, WorkStop, WorkView } from '@genoffice/project-store/work-api'
import type { WorkEvent } from './events'
import { workShellText } from './shell-text'

/**
 * Tells the person about work they do not see: a mark on the project's tab, and a system
 * notification while the app is not in front. Notifications name the project and its
 * documents and carry nothing of what is in them.
 */

export interface SystemNotice {
  title: string
  body: string
  onClick(): void
}

export interface AttentionDeps {
  /** A window of the app has the focus */
  isInFront(): boolean
  /** The projects whose tabs the person has before them now */
  lookedAt(): readonly ProjectId[]
  /** Puts the mark on the project's tab, if it has one, or takes it off */
  mark(projectId: ProjectId, isOn: boolean): void
  settings(projectId: ProjectId): Pick<WorkSettings, 'notify'>
  projectName(projectId: ProjectId): Promise<string | null>
  /** null: the document is not there any more */
  documentName(projectId: ProjectId, id: string): string | null
  notify(notice: SystemNotice): void
  /** Brings the project's tab to the front with this view */
  show(projectId: ProjectId, view: WorkView, id?: string): void
  lang(): Lang
  log(message: string, error: unknown): void
}

export interface Attention {
  happened(event: WorkEvent): void
  /** Another tab is shown, or a window got the focus */
  looked(): void
}

/** The person did it, or is about to be gone */
const SILENT_STOPS: readonly WorkStop['why'][] = ['person', 'ai-off', 'app-closed']
const NAMES_SHOWN = 3

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export function createAttention(deps: AttentionDeps): Attention {
  /** Stops of one moment come one event for each conversation; they are told together */
  const stopping = new Map<ProjectId, string[]>()

  const namesOf = (names: readonly string[]): string => {
    const shown = names.slice(0, NAMES_SHOWN).join(', ')
    const count = names.length - NAMES_SHOWN
    return count > 0 ? workShellText(deps.lang(), 'moreNames', { names: shown, count }) : shown
  }

  const tell = async (
    projectId: ProjectId,
    body: string,
    view: WorkView,
    id?: string,
  ): Promise<void> => {
    try {
      if (deps.isInFront() || !deps.settings(projectId).notify) return
      const name = await deps.projectName(projectId).catch(() => null)
      deps.notify({
        title: name ?? productName(deps.lang()),
        body,
        onClick: () => deps.show(projectId, view, id),
      })
    } catch (error) {
      deps.log('[work] a notification could not be shown', error)
    }
  }

  const tellStopped = (projectId: ProjectId, names: string[]): void => {
    const together = stopping.get(projectId)
    if (together) {
      together.push(...names)
      return
    }
    stopping.set(projectId, names)
    queueMicrotask(() => {
      stopping.delete(projectId)
      if (names.length === 0) return
      const body = workShellText(deps.lang(), 'notifyStopped', { names: namesOf(names) })
      void tell(projectId, body, 'documents')
    })
  }

  return {
    happened(event) {
      const { projectId } = event
      if (event.kind === 'started' || event.kind === 'made' || event.kind === 'waits') return
      if (event.kind === 'stopped' && SILENT_STOPS.includes(event.stop.why)) return
      if (!deps.lookedAt().includes(projectId)) deps.mark(projectId, true)

      if (event.kind === 'asking') {
        const body = workShellText(deps.lang(), 'notifyAsking', { name: event.name })
        void tell(projectId, body, 'question', event.id)
      } else if (event.kind === 'stopped') {
        const names = event.ids.flatMap((id) => deps.documentName(projectId, id) ?? [])
        tellStopped(projectId, names)
      } else {
        const names = namesOf(event.made.map(fileName))
        const text = event.changed === undefined ? 'notifyFinished' : 'notifyDone'
        void tell(projectId, workShellText(deps.lang(), text, { names }), 'documents')
      }
    },
    looked() {
      for (const projectId of deps.lookedAt()) deps.mark(projectId, false)
    },
  }
}

export interface StayAwakeDeps {
  /** The projects in which a document is being written now */
  writing(): readonly ProjectId[]
  settings(projectId: ProjectId): Pick<WorkSettings, 'stayAwake'>
  /** The PC may not go to sleep, or may again; its screen may always go dark */
  keepAwake(isOn: boolean): void
}

export interface StayAwake {
  /** The work or a setting changed */
  check(): void
  /** The app ends: the PC may sleep from here on, whatever is still told */
  end(): void
}

export function createStayAwake({ writing, settings, keepAwake }: StayAwakeDeps): StayAwake {
  let isOn = false
  let isOver = false
  const set = (next: boolean): void => {
    if (next === isOn) return
    isOn = next
    keepAwake(next)
  }
  return {
    check: () => set(!isOver && writing().some((id) => settings(id).stayAwake)),
    end() {
      isOver = true
      set(false)
    },
  }
}
