import type { ProjectId } from '@genoffice/project-store'
import type { WaitsForDocument } from '@genoffice/project-store/work-api'
import type { AiNotice, SaveNoticeAnswer } from '../../../shared/save-notice-api'
import type { ProjectGuide } from '../project-guide'
import type { WorkBoard, WorkEntry } from './board'
import type { WorkEvent } from './events'
import { samePath } from './line'

/** The line above an open document that the work changes, or changed a moment ago (spec 3.5) */

export interface OpenTab {
  tabId: string
  path: string
}

export interface NoticesDeps {
  board: Pick<WorkBoard, 'entries' | 'record'>
  guide: Pick<ProjectGuide, 'documentRelativePath'>
  /** Tabs that show a document now, without windows of their own */
  tabs(): readonly OpenTab[]
  /** What keeps the document of this work from being changed right now */
  keptBy(id: string): WaitsForDocument | undefined
  stop(projectId: ProjectId, id: string): Promise<void>
  /** Shows the changed places of the document in the project's tab */
  check(projectId: ProjectId, path: string): void
}

type Phase = AiNotice['ai']

interface Line {
  tabId: string
  projectId: ProjectId
  id: string
  path: string
  view: AiNotice
}

function phaseOf({ job, dropped }: WorkEntry, keptBy: NoticesDeps['keptBy']): Phase | null {
  if (dropped || job.how !== 'edit') return null
  const { kind } = job.state
  // `ready` asks the person to save, which ends no other wait
  if (kind === 'waiting' && job.ready) return keptBy(job.id) === 'unsaved' ? 'ready' : 'changing'
  return kind === 'writing' || kind === 'asking' ? 'changing' : null
}

export class WorkNotices {
  private lines: Line[] = []
  /** What is in the documents since, by tab: it stays until the person closes it, or the tab */
  private readonly changed = new Map<string, Line>()
  private readonly closed = new Set<string>()
  private last = 0

  constructor(private readonly deps: NoticesDeps) {}

  notices(): { tabId: string; notice: AiNotice }[] {
    return this.lines.map(({ tabId, view }) => ({ tabId, notice: view }))
  }

  /** The changes got into a document */
  happened(event: WorkEvent): void {
    if (event.kind !== 'made' || !event.changed) return
    const { projectId, path, changed, job, reopen } = event
    for (const { tabId } of this.showing(projectId, path)) {
      this.changed.delete(tabId)
      if (changed.made === 0) continue
      const { made, left: kept } = changed
      const view = { ai: 'changed' as const, made, kept, ...(reopen && { reopen }) }
      const line = { tabId, projectId, id: job.id, path }
      this.changed.set(tabId, { ...line, view: { number: this.next(), ...view } })
    }
  }

  /** The work or the tabs may be other ones than before; whether a line is */
  update(): boolean {
    const tabs = this.deps.tabs()
    for (const [tabId, { projectId, path }] of this.changed) {
      if (!this.showing(projectId, path, tabs).some((tab) => tab.tabId === tabId)) {
        this.changed.delete(tabId)
      }
    }
    const lines = new Map<string, Line>(this.changed)
    for (const entry of tabs.length > 0 ? this.deps.board.entries() : []) {
      const ai = phaseOf(entry, this.deps.keptBy)
      if (!ai) continue
      const { projectId, job } = entry
      for (const { tabId } of this.showing(projectId, job.base!, tabs)) {
        if (this.closed.has(keyOf(tabId, job.id, ai))) continue
        const known = this.lines.find(
          (line) => line.tabId === tabId && line.id === job.id && line.view.ai === ai,
        )
        const line = { tabId, projectId, id: job.id, path: job.base! }
        lines.set(tabId, { ...line, view: known?.view ?? { number: this.next(), ai } })
      }
    }
    const before = this.lines
    this.lines = [...lines.values()]
    return (
      before.length !== this.lines.length ||
      this.lines.some(({ view }, n) => view.number !== before[n]!.view.number)
    )
  }

  /** false when there is no such line, or it did not offer that */
  async answer(number: number, answer: SaveNoticeAnswer): Promise<boolean> {
    const line = this.lines.find(({ view }) => view.number === number)
    if (!line) return false
    const { tabId, projectId, id, path, view } = line
    const isOffered = answer === 'close' || answer === (view.ai === 'changed' ? 'check' : 'stop')
    if (!isOffered) return false
    if (view.ai === 'changed') this.changed.delete(tabId)
    else this.closed.add(keyOf(tabId, id, view.ai))
    this.update()
    if (answer === 'stop') await this.deps.stop(projectId, id)
    if (answer === 'check') this.deps.check(projectId, path)
    return true
  }

  private showing(projectId: ProjectId, path: string, tabs = this.deps.tabs()): OpenTab[] {
    return tabs.filter((tab) => {
      const own = this.deps.guide.documentRelativePath(projectId, tab.path)
      return own !== null && samePath(own, path)
    })
  }

  /** Down from -1: the numbers of the other lines go up, and no number may be given twice */
  private next(): number {
    return --this.last
  }
}

const keyOf = (tabId: string, id: string, ai: Phase) => `${tabId} ${id} ${ai}`
