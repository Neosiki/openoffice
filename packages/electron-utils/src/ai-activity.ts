/**
 * The AI work the app's screens started that is running now, so the shell can
 * say how much is running and stop all of it (turning AI off in Settings).
 * One job is one AI chat turn receiving its answer (per tab), one running
 * translation or AI reading job, one generation of the create window, one run
 * of the agent window, or one answer of home's ask box. Work the terminal
 * command or MCP started is not registered here: it is neither counted nor
 * stopped.
 *
 * In-process and Electron-free: the shell and the editor mains share it
 * because they run in the same main process.
 */

export type AiJobKind = 'chat' | 'document-job' | 'generate' | 'agent' | 'home-ask'

export interface AiJob {
  kind: AiJobKind
  /** stop the job; may finish later, a throw counts as stopped */
  stop: () => void | Promise<unknown>
  /**
   * Jobs sharing a group count as one, e.g. the parallel model calls of one
   * tab's chat turn. Without a group every job counts on its own.
   */
  group?: string
  /**
   * Keep the group counted this long after the job ends, so a chat turn that
   * pauses between model calls (its tools run in the screen) is not "nothing
   * running" for that moment. Only meaningful with a group.
   */
  lingerMs?: number
  /** the webContents id of the window the work belongs to */
  owner?: number
}

interface LingeringGroup {
  timer: ReturnType<typeof setTimeout>
  owner: number | undefined
}

interface AiActivityState {
  jobs: Set<AiJob>
  /** jobs stop-all ended: their own end does not linger */
  stoppedByAll: WeakSet<AiJob>
  listeners: Set<(count: number) => void>
  /** groups whose last job ended a moment ago, with the timer that forgets them */
  lingering: Map<string, LingeringGroup>
  /** windows whose screen said an AI run is going on (see noteAiRun) */
  runs: Set<number>
}

// Symbol.for: one state for multiple bundled copies of this module (see
// navigation-guard.ts), so the shell sees the work an editor's copy registered
const STATE = Symbol.for('genoffice.running-ai-work')

function sharedState(): AiActivityState {
  const holder = globalThis as unknown as Record<symbol, AiActivityState | undefined>
  return (holder[STATE] ??= {
    jobs: new Set(),
    stoppedByAll: new WeakSet(),
    listeners: new Set(),
    lingering: new Map(),
    runs: new Set(),
  })
}

const { jobs, stoppedByAll, listeners, lingering, runs } = sharedState()

function count(): number {
  const groups = new Set<string>(lingering.keys())
  let single = 0
  for (const job of jobs) {
    if (job.group === undefined) single++
    else groups.add(job.group)
  }
  return single + groups.size
}

function changed(): void {
  const count_ = count()
  for (const listener of [...listeners]) {
    try {
      listener(count_)
    } catch {
      // one listener's failure does not keep the others uninformed
    }
  }
}

/**
 * Register a running job. The returned handle unregisters it; call it when
 * the job ends however it ends. A second call does nothing.
 */
export function registerAiJob(job: AiJob): () => void {
  const entry: AiJob = { kind: job.kind, stop: job.stop }
  if (job.owner !== undefined) entry.owner = job.owner
  if (job.group !== undefined) {
    entry.group = job.group
    const paused = lingering.get(job.group)
    if (paused !== undefined) {
      clearTimeout(paused.timer)
      lingering.delete(job.group)
    }
  }
  jobs.add(entry)
  changed()
  return () => {
    if (!jobs.delete(entry)) return
    const group = entry.group
    const linger = stoppedByAll.has(entry) ? 0 : (job.lingerMs ?? 0)
    if (group !== undefined && linger > 0 && ![...jobs].some((j) => j.group === group)) {
      const timer = setTimeout(() => {
        if (lingering.get(group)?.timer === timer) {
          lingering.delete(group)
          changed()
        }
      }, linger)
      // a lingering count never keeps a process alive
      ;(timer as { unref?: () => void }).unref?.()
      lingering.set(group, { timer, owner: entry.owner })
    }
    changed()
  }
}

/** How many jobs run now; jobs of one group count once */
export function runningAiJobCount(): number {
  return count()
}

/**
 * Stop every job running now and wait for their stops. Each job leaves the
 * registry once its stop settled, even when the job forgets to unregister.
 * A job registered while this runs is not stopped. Answers how many it stopped.
 */
export async function stopAllAiJobs(): Promise<number> {
  const running = [...jobs]
  const before = count()
  // a group between two model calls has nothing to stop now; its next call is
  // refused once AI is off, so it is only forgotten here
  const hadLingering = lingering.size > 0
  for (const { timer } of lingering.values()) clearTimeout(timer)
  lingering.clear()
  await Promise.all(
    running.map(async (job) => {
      stoppedByAll.add(job)
      try {
        await job.stop()
      } catch {
        // a stop that throws still counts: the job is no longer wanted
      }
      if (jobs.delete(job)) changed()
    }),
  )
  if (hadLingering) changed()
  return before
}

/** Hear the running count after every change; returns the unsubscribe */
export function onAiJobsChanged(listener: (count: number) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * A window's screen says its AI run began or ended. The jobs above are single
 * model calls, and a run also has moments without one: its tools at work, or a
 * question the person has not answered. A noted run is neither counted nor
 * stopped, it only makes `aiRunningIn` true. A window has one run at a time, so
 * a repeated start or end changes nothing.
 */
export function noteAiRun(owner: number, active: boolean): void {
  if (active) runs.add(owner)
  else runs.delete(owner)
}

/** The window closed or loaded again: the run it noted will never report its end */
export function forgetAiRun(owner: number): void {
  runs.delete(owner)
}

/** Whether AI is at work in this window: a job, the pause of a job group, or a noted run */
export function aiRunningIn(owner: number): boolean {
  if (runs.has(owner)) return true
  for (const job of jobs) if (job.owner === owner) return true
  for (const group of lingering.values()) if (group.owner === owner) return true
  return false
}
