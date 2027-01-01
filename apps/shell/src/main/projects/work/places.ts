import type { ProjectId } from '@genoffice/project-store'
import type { WorkSettings } from '@genoffice/project-store/work-api'
import { lowMemoryLineMB } from '../../low-memory'
import type { WorkBoard, WorkEntry } from './board'
import { inLine } from './line'
import type { StoredJob } from './records'
import type { Connection, Live, WorkRuns } from './runs'

/** So long after its start a run may not have taken the memory it is going to take */
export const MEMORY_SETTLE_MS = 15_000

export type HoldReason = 'memory' | 'connection'

export interface PlacesDeps {
  board: WorkBoard
  runs: WorkRuns
  connectionOf(job: StoredJob): Connection | null
  memory(): { freeMB: number; totalMB: number }
  settings(projectId: ProjectId): WorkSettings
  now(): number
  /** The document it is for is not free: it stands in nobody's way */
  isKept(id: string): boolean
  /** Asked last, before a new run. false: nobody knows yet whether its document is free */
  mayBegin(entry: WorkEntry): boolean
}

/** Says which document of all projects goes next, and what keeps one from starting */
export class WorkPlaces {
  /** Since when a project could write one more document, in turns: the lowest goes first */
  private readonly since = new Map<ProjectId, number>()
  private turn = 0

  constructor(private readonly deps: PlacesDeps) {}

  /** Starts as many as may start with `begin`; what keeps the others, by document id */
  fill(begin: (entry: WorkEntry, connection: Connection) => void): Map<string, HoldReason> {
    const held = new Map<string, HoldReason>()
    const passed = new Set<ProjectId>()
    let isShort = false
    for (;;) {
      const next = this.next(held, passed)
      if (!next) return held
      const { projectId, job } = next
      const live = this.deps.runs.of(job.id)
      const connection = live?.connection ?? this.deps.connectionOf(job)
      const reason: HoldReason | null = connection
        ? this.reasonToHold(live, connection, isShort)
        : 'connection'
      if (connection && !reason) {
        // others would take the place it is about to get; it is known in a moment
        if (!live && !this.deps.mayBegin(next)) return held
        this.since.delete(projectId)
        begin(next, connection)
        continue
      }
      held.set(job.id, reason ?? 'connection')
      // nobody goes ahead of the one that waited longest because it takes less
      isShort ||= reason === 'memory'
      if (this.deps.settings(projectId).mode === 'turn') passed.add(projectId)
    }
  }

  private next(
    held: ReadonlyMap<string, HoldReason>,
    passed: ReadonlySet<ProjectId>,
  ): WorkEntry | null {
    const { board, runs, settings } = this.deps
    const taken = runs.placesTaken()
    let first: { projectId: ProjectId; id: string; rank: number } | null = null
    for (const projectId of board.ids()) {
      const line = inLine(board.record(projectId).orders).filter(
        ({ id }) => !runs.isEnding(id) && !this.deps.isKept(id),
      )
      const { mode, cap } = settings(projectId)
      const places = mode === 'turn' ? 1 : cap === 'auto' ? Infinity : cap
      if (
        line.length === 0 ||
        taken.filter((live) => live.projectId === projectId).length >= places
      ) {
        this.since.delete(projectId)
        continue
      }
      const since = this.since.get(projectId) ?? ++this.turn
      this.since.set(projectId, since)
      const job = passed.has(projectId) ? undefined : line.find(({ id }) => !held.has(id))
      if (!job) continue
      // an answered document goes ahead of every one that only waits
      const answered = job.state.kind === 'waiting' ? job.state.first : undefined
      const rank = answered === undefined ? since : answered - Number.MAX_SAFE_INTEGER
      if (!first || rank < first.rank) first = { projectId, id: job.id, rank }
    }
    return first && board.find(first.projectId, first.id)
  }

  private reasonToHold(
    live: Live | undefined,
    { key, single, estimateMB }: Connection,
    isShort: boolean,
  ): HoldReason | null {
    const taken = this.deps.runs.placesTaken()
    if (single && taken.some(({ connection }) => connection.key === key)) return 'connection'
    // a run that waited for its answer has the memory it needs; one always runs
    if (live || taken.length === 0) return null
    return isShort || !this.hasMemory(estimateMB) ? 'memory' : null
  }

  private hasMemory(estimateMB: number): boolean {
    const { freeMB, totalMB } = this.deps.memory()
    const isYoung = ({ since }: Live) => this.deps.now() - since < MEMORY_SETTLE_MS
    const young = this.deps.runs.all().filter(isYoung)
    const coming = young.reduce((sum, { connection }) => sum + connection.estimateMB, 0)
    return freeMB - coming - estimateMB > 2 * lowMemoryLineMB(totalMB)
  }
}
