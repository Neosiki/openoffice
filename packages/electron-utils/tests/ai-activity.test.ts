import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  aiRunningIn,
  forgetAiRun,
  noteAiRun,
  onAiJobsChanged,
  registerAiJob,
  runningAiJobCount,
  stopAllAiJobs,
} from '../src/ai-activity'

const handles: Array<() => void> = []
function track(handle: () => void): () => void {
  handles.push(handle)
  return handle
}

afterEach(() => {
  for (const handle of handles.splice(0)) handle()
})

describe('AI job registry', () => {
  it('counts the registered jobs and forgets an unregistered one', () => {
    expect(runningAiJobCount()).toBe(0)
    const a = track(registerAiJob({ kind: 'chat', stop: () => undefined }))
    track(registerAiJob({ kind: 'generate', stop: () => undefined }))
    expect(runningAiJobCount()).toBe(2)
    a()
    expect(runningAiJobCount()).toBe(1)
    // a second call of the same handle does nothing
    a()
    expect(runningAiJobCount()).toBe(1)
  })

  it('stops every job, waits for the stops and answers how many it stopped', async () => {
    const order: string[] = []
    track(
      registerAiJob({
        kind: 'document-job',
        stop: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5))
          order.push('slow')
        },
      }),
    )
    track(registerAiJob({ kind: 'agent', stop: () => void order.push('fast') }))
    const stopped = await stopAllAiJobs()
    expect(stopped).toBe(2)
    expect(order.sort()).toEqual(['fast', 'slow'])
    expect(runningAiJobCount()).toBe(0)
  })

  it('still stops the others when one stop throws', async () => {
    const stop = vi.fn()
    track(
      registerAiJob({
        kind: 'chat',
        stop: () => {
          throw new Error('boom')
        },
      }),
    )
    track(
      registerAiJob({
        kind: 'home-ask',
        stop: async () => {
          throw new Error('async boom')
        },
      }),
    )
    track(registerAiJob({ kind: 'chat', stop }))
    expect(await stopAllAiJobs()).toBe(3)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(runningAiJobCount()).toBe(0)
  })

  it('answers 0 when nothing runs', async () => {
    expect(await stopAllAiJobs()).toBe(0)
  })

  it('does not stop a job registered while the others are being stopped', async () => {
    const late = vi.fn()
    track(
      registerAiJob({
        kind: 'chat',
        stop: () => {
          track(registerAiJob({ kind: 'chat', stop: late }))
        },
      }),
    )
    expect(await stopAllAiJobs()).toBe(1)
    expect(late).not.toHaveBeenCalled()
    expect(runningAiJobCount()).toBe(1)
  })

  it('tells listeners the count after every change', async () => {
    const seen: number[] = []
    const off = onAiJobsChanged((count) => seen.push(count))
    const a = track(registerAiJob({ kind: 'chat', stop: () => undefined }))
    track(registerAiJob({ kind: 'chat', stop: () => undefined }))
    a()
    await stopAllAiJobs()
    off()
    track(registerAiJob({ kind: 'chat', stop: () => undefined }))
    expect(seen).toEqual([1, 2, 1, 0])
  })
})

describe('AI job groups', () => {
  afterEach(async () => {
    vi.useRealTimers()
    await stopAllAiJobs()
  })

  it('counts the jobs of one group once', () => {
    track(registerAiJob({ kind: 'chat', stop: () => undefined, group: 'tab:1' }))
    track(registerAiJob({ kind: 'chat', stop: () => undefined, group: 'tab:1' }))
    track(registerAiJob({ kind: 'chat', stop: () => undefined, group: 'tab:2' }))
    track(registerAiJob({ kind: 'document-job', stop: () => undefined }))
    expect(runningAiJobCount()).toBe(3)
  })

  it('keeps a group counted between two calls of a turn, then forgets it', () => {
    vi.useFakeTimers()
    const first = registerAiJob({
      kind: 'chat',
      stop: () => undefined,
      group: 'tab:1',
      lingerMs: 3000,
    })
    first()
    expect(runningAiJobCount()).toBe(1)
    // the turn's next call arrives inside the pause: still one job
    const second = registerAiJob({
      kind: 'chat',
      stop: () => undefined,
      group: 'tab:1',
      lingerMs: 3000,
    })
    expect(runningAiJobCount()).toBe(1)
    second()
    vi.advanceTimersByTime(2999)
    expect(runningAiJobCount()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(runningAiJobCount()).toBe(0)
  })

  it('stop-all forgets a lingering group and counts it as stopped', async () => {
    vi.useFakeTimers()
    const end = registerAiJob({
      kind: 'chat',
      stop: () => undefined,
      group: 'tab:1',
      lingerMs: 3000,
    })
    end()
    expect(await stopAllAiJobs()).toBe(1)
    expect(runningAiJobCount()).toBe(0)
  })
})

describe('a job stop-all ended', () => {
  it('does not linger once it reports its end', async () => {
    vi.useFakeTimers()
    const end: () => void = registerAiJob({
      kind: 'chat',
      stop: () => end(),
      group: 'tab:9',
      lingerMs: 3000,
    })
    expect(await stopAllAiJobs()).toBe(1)
    expect(runningAiJobCount()).toBe(0)
    vi.useRealTimers()
  })
})

describe('AI running in one window', () => {
  afterEach(async () => {
    vi.useRealTimers()
    await stopAllAiJobs()
    forgetAiRun(1)
    forgetAiRun(2)
  })

  it('is a job of that window, with or without a group', () => {
    expect(aiRunningIn(1)).toBe(false)
    const single = track(registerAiJob({ kind: 'chat', stop: () => undefined, owner: 1 }))
    expect(aiRunningIn(1)).toBe(true)
    expect(aiRunningIn(2)).toBe(false)
    single()
    expect(aiRunningIn(1)).toBe(false)
    track(registerAiJob({ kind: 'chat', stop: () => undefined, group: 'tab:2', owner: 2 }))
    expect(aiRunningIn(1)).toBe(false)
    expect(aiRunningIn(2)).toBe(true)
  })

  it('does not take the work of no window for anyone’s', () => {
    track(registerAiJob({ kind: 'agent', stop: () => undefined }))
    expect(aiRunningIn(1)).toBe(false)
    expect(runningAiJobCount()).toBe(1)
  })

  it('stays true through the pause between two model calls of a turn', () => {
    vi.useFakeTimers()
    const call = () =>
      registerAiJob({
        kind: 'chat',
        stop: () => undefined,
        group: 'tab:1',
        lingerMs: 3000,
        owner: 1,
      })
    call()()
    expect(aiRunningIn(1)).toBe(true)
    expect(aiRunningIn(2)).toBe(false)
    vi.advanceTimersByTime(2000)
    call()()
    vi.advanceTimersByTime(2999)
    expect(aiRunningIn(1)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(aiRunningIn(1)).toBe(false)
  })

  it('is a run its screen noted, however long the pause between two calls', () => {
    noteAiRun(1, true)
    registerAiJob({ kind: 'chat', stop: () => undefined, owner: 1 })()
    expect(aiRunningIn(1)).toBe(true)
    expect(aiRunningIn(2)).toBe(false)
    noteAiRun(1, false)
    expect(aiRunningIn(1)).toBe(false)
  })

  it('takes a repeated start or end as the one it repeats', () => {
    noteAiRun(1, true)
    noteAiRun(1, true)
    noteAiRun(1, false)
    expect(aiRunningIn(1)).toBe(false)
    noteAiRun(1, false)
    noteAiRun(1, true)
    expect(aiRunningIn(1)).toBe(true)
  })

  it('forgets the noted run of a window that went away, not its running job', () => {
    noteAiRun(1, true)
    noteAiRun(2, true)
    const job = track(registerAiJob({ kind: 'chat', stop: () => undefined, owner: 1 }))
    forgetAiRun(1)
    expect(aiRunningIn(1)).toBe(true)
    job()
    expect(aiRunningIn(1)).toBe(false)
    expect(aiRunningIn(2)).toBe(true)
  })

  it('neither counts nor stops a noted run, and tells no listener of it', async () => {
    const seen = vi.fn()
    const off = onAiJobsChanged(seen)
    noteAiRun(1, true)
    expect(runningAiJobCount()).toBe(0)
    expect(await stopAllAiJobs()).toBe(0)
    expect(seen).not.toHaveBeenCalled()
    off()
    expect(aiRunningIn(1)).toBe(true)
  })

  it('answers the same from two copies of this module in one process', async () => {
    vi.resetModules()
    const copy = await import('../src/ai-activity')
    expect(copy.aiRunningIn).not.toBe(aiRunningIn)
    copy.noteAiRun(1, true)
    expect(aiRunningIn(1)).toBe(true)
    track(copy.registerAiJob({ kind: 'chat', stop: () => undefined, owner: 2 }))
    expect(aiRunningIn(2)).toBe(true)
    expect(runningAiJobCount()).toBe(1)
  })
})
