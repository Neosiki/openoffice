/** The ways a document stops, and that nothing is left running after any of them */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runningAiJobCount, stopAllAiJobs } from '@genoffice/electron-utils/ai-activity'
import { IPC_STREAM_SILENCE_TIMEOUT_MS, type QuestionCardAnswer } from '@genoffice/agent-core'
import type { WorkStop } from '@genoffice/project-store/work-api'
import { PARK_AFTER_MS } from '../src/main/projects/work/runner'
import type { MakeDeps, RunOutcome } from '../src/main/projects/work/types'
import {
  call,
  card,
  fakeMake,
  fakeReport,
  jobOf,
  runnerOf,
  say,
  scripted,
  submit,
  textOf,
  untilStopped,
  write,
  type Step,
} from './helpers/work-fakes'

const never = () => new AbortController().signal

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  // nothing of a run is left behind, however it ended
  expect(runningAiJobCount()).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
  vi.useRealTimers()
})

const stopOf = (outcome: RunOutcome): WorkStop | undefined =>
  outcome.kind === 'stopped' ? outcome.stop : undefined

describe('each kind of stop', () => {
  const failing =
    (fields: Parameters<Parameters<Step>[0]['emit']>[0]): Step =>
    ({ emit }) =>
      emit(fields)

  it.each<[string, Parameters<typeof failing>[0], WorkStop]>([
    [
      'limit',
      { type: 'error', errorCode: 'rate-limit', errorProvider: 'codex', errorResetsAt: 5 },
      { why: 'limit', kind: 'rate-limit', provider: 'codex', resetsAt: 5 },
    ],
    [
      'connection',
      { type: 'error', errorCode: 'signed-out', errorProvider: 'codex' },
      { why: 'connection', kind: 'signed-out', provider: 'codex' },
    ],
    ['drive', { type: 'error', error: 'no', refusedBy: 'drive' }, { why: 'drive' }],
    ['ai-off', { type: 'error', error: 'no', refusedBy: 'ai-off' }, { why: 'ai-off' }],
  ])('%s, with the parts so far on record', async (_name, chunk, stop) => {
    const model = scripted([write('part', true), failing(chunk)])
    const { report, drafts } = fakeReport()
    const outcome = await runnerOf(model).run(jobOf(), report, never())
    expect(stopOf(outcome)).toEqual(stop)
    expect(drafts).toEqual([{ content: 'part' }])
    expect(model.left()).toBe(0)
  })

  it('keeps a file that is made when the last words fail', async () => {
    const model = scripted([
      write('text'),
      failing({ type: 'error', errorCode: 'rate-limit', errorProvider: 'codex' }),
    ])
    const outcome = await runnerOf(model).run(jobOf(), fakeReport().report, never())
    expect(outcome).toMatchObject({ kind: 'made', said: '' })
  })

  it('does not take the failure of a turn that was tried again for the end', async () => {
    const model = scripted([
      failing({ type: 'error', error: 'closed (empty stream)' }),
      write('text'),
      say('ok'),
    ])
    const running = runnerOf(model).run(jobOf(), fakeReport().report, never())
    await vi.advanceTimersByTimeAsync(1_000)
    expect((await running).kind).toBe('made')
  })
})

describe('stopping', () => {
  /** Runs until `at` is reached, then stops the way `how` does */
  async function stopAt(
    steps: Step[],
    options: {
      ready: (control: { stop: () => void }) => Parameters<typeof runnerOf>[1]
      report?: Parameters<typeof fakeReport>[0]
      how?: 'person' | 'ai-off'
      format?: 'docx' | 'hwpx' | 'md'
    },
  ) {
    const controller = new AbortController()
    let off: Promise<number> | undefined
    const stop = () => {
      if (options.how === 'ai-off') off = stopAllAiJobs()
      else controller.abort()
    }
    const model = scripted(steps)
    const { run, project } = runnerOf(model, options.ready({ stop }))
    const outcome = await run(
      jobOf({ format: options.format ?? 'md' }),
      fakeReport(options.report).report,
      controller.signal,
    )
    if (options.how === 'ai-off') expect(await off).toBe(1)
    expect(model.active()).toBe(0)
    expect(model.left()).toBe(0)
    return { outcome, project, model }
  }

  it.each(['person', 'ai-off'] as const)('during a model turn (%s)', async (how) => {
    let stopNow: () => void = () => undefined
    const { outcome, project } = await stopAt(
      [
        async (turn) => {
          queueMicrotask(stopNow)
          await turn.hang()
        },
      ],
      {
        how,
        ready: ({ stop }) => {
          stopNow = stop
          return {}
        },
      },
    )
    expect(stopOf(outcome)).toEqual({ why: how })
    expect(project.closed).toHaveBeenCalledOnce()
  })

  it.each(['person', 'ai-off'] as const)('while the question is open (%s)', async (how) => {
    let stopNow: () => void = () => undefined
    const { outcome } = await stopAt([call('ask_questions', card('점심'))], {
      how,
      ready: ({ stop }) => {
        stopNow = stop
        return {}
      },
      report: {
        ask: () => {
          queueMicrotask(stopNow)
          return new Promise(() => undefined)
        },
      },
    })
    expect(stopOf(outcome)).toEqual({ why: how })
  })

  it('waits for a file that is being made, and does not begin one that waits its turn', async () => {
    let built = false
    const { outcome } = await stopAt([write('text')], {
      format: 'docx',
      ready: ({ stop }) => ({
        make: fakeMake({
          docxFromMarkdown: async () => {
            stop()
            for (let i = 0; i < 100; i++) await Promise.resolve()
            built = true
            return new Uint8Array()
          },
        }),
      }),
    })
    expect(stopOf(outcome)).toEqual({ why: 'person' })
    expect(built).toBe(true)

    const docxFromMarkdown = vi.fn()
    const waiting = await stopAt([write('text')], {
      format: 'docx',
      ready: ({ stop }) => ({
        make: fakeMake({
          docxFromMarkdown,
          alone: (async (build: () => Promise<unknown>) => {
            stop()
            return build()
          }) as MakeDeps['alone'],
        }),
      }),
    })
    expect(stopOf(waiting.outcome)).toEqual({ why: 'person' })
    expect(docxFromMarkdown).not.toHaveBeenCalled()
  })

  it.each([
    ['person', 'docx'],
    ['ai-off', 'docx'],
    ['person', 'hwpx'],
    ['ai-off', 'hwpx'],
  ] as const)('reaches the converter (%s, %s)', async (how, format) => {
    const { outcome } = await stopAt([write('text')], {
      ...{ how, format },
      ready: ({ stop }) => {
        const hangs = (signal: AbortSignal) => {
          queueMicrotask(stop)
          return untilStopped(signal)
        }
        return {
          make: fakeMake(
            format === 'docx'
              ? { docxFromMarkdown: (_markdown, signal) => hangs(signal) }
              : { hangulFromDocx: (_docx, _format, signal) => hangs(signal) },
          ),
        }
      },
    })
    expect(stopOf(outcome)).toEqual({ why: how })
  })

  it('does not wait for the conversion of another document', async () => {
    const { outcome } = await stopAt([write('text')], {
      format: 'docx',
      ready: ({ stop }) => ({
        make: fakeMake({
          alone: () => {
            queueMicrotask(stop)
            return new Promise(() => undefined)
          },
        }),
      }),
    })
    expect(stopOf(outcome)).toEqual({ why: 'person' })
  })

  it('is over only when the program that went silent has ended', async () => {
    let gone = false
    const model = scripted([
      async (turn) => {
        await turn.hang()
        await new Promise((resolve) => setTimeout(resolve, 500))
        gone = true
      },
    ])
    const running = runnerOf(model)
      .run(jobOf(), fakeReport().report, never())
      .then((outcome) => ({ outcome, gone }))
    await vi.advanceTimersByTimeAsync(IPC_STREAM_SILENCE_TIMEOUT_MS + 500)
    expect(await running).toMatchObject({
      gone: true,
      outcome: { kind: 'stopped', stop: { why: 'connection', kind: 'timeout' } },
    })
  })

  it('while the project is opened, and before anything began', async () => {
    const { outcome, project } = await stopAt([], {
      ready: ({ stop }) => ({
        openReading: async () => {
          stop()
          return { reading: { systemPrompt: '', tools: [], executeTool: vi.fn() }, close: vi.fn() }
        },
      }),
    })
    expect(stopOf(outcome)).toEqual({ why: 'person' })
    expect(project.calls).toEqual([])
    const model = scripted([])
    const gone = AbortSignal.abort()
    expect(stopOf(await runnerOf(model).run(jobOf(), fakeReport().report, gone))).toEqual({
      why: 'person',
    })
  })
})

describe('a question to an agent program', () => {
  const asking: Step = async (turn) => {
    await turn.live('ask_questions', card('점심'))
    await turn.hang()
  }

  it('lets the program go when it stays open for too long', async () => {
    const model = scripted([
      async (turn) => {
        await new Promise((resolve) => setTimeout(resolve, 60_000))
        await asking(turn)
      },
    ])
    let parked: RunOutcome | null = null
    const { report } = fakeReport({ ask: () => new Promise<QuestionCardAnswer>(() => undefined) })
    const running = runnerOf(model)
      .run(jobOf(), report, never())
      .then((outcome) => (parked = outcome))
    await vi.advanceTimersByTimeAsync(PARK_AFTER_MS - 1)
    expect(parked).toBeNull()
    expect(model.active()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await running
    expect(parked).toEqual({ kind: 'parked' })
    expect(model.active()).toBe(0)
  })

  it('leaves no clock behind when AI is turned off while it is open', async () => {
    const model = scripted([asking])
    const { report } = fakeReport({ ask: () => new Promise<QuestionCardAnswer>(() => undefined) })
    const running = runnerOf(model).run(jobOf(), report, never())
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await stopAllAiJobs()).toBe(1)
    expect(await running).toEqual({ kind: 'stopped', stop: { why: 'ai-off' } })
  })

  it('goes on in the same turn when the answer comes in time', async () => {
    let answer: (answer: QuestionCardAnswer) => void = () => undefined
    const model = scripted([
      async (turn) => {
        const { output } = await turn.live('ask_questions', card('점심'))
        await turn.live('write_document', { content: output, more: false })
      },
    ])
    const { report } = fakeReport({ ask: () => new Promise((resolve) => (answer = resolve)) })
    const running = runnerOf(model).run(jobOf(), report, never())
    await vi.advanceTimersByTimeAsync(PARK_AFTER_MS - 1)
    answer(submit({ q0: '도시락' }))
    const outcome = await running
    expect(outcome.kind === 'made' && textOf(outcome.file.bytes)).toContain('- 점심: 도시락')
  })

  it('waits as long as it takes with any other connection', async () => {
    let answer: (answer: QuestionCardAnswer) => void = () => undefined
    const model = scripted([call('ask_questions', card('점심')), write('x'), say('ok')])
    const { report } = fakeReport({ ask: () => new Promise((resolve) => (answer = resolve)) })
    const running = runnerOf(model).run(jobOf(), report, never())
    await vi.advanceTimersByTimeAsync(10 * PARK_AFTER_MS)
    expect(model.active()).toBe(0)
    answer(submit({ q0: '도시락' }))
    expect((await running).kind).toBe('made')
  })
})
