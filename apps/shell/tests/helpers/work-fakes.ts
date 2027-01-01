/** A scripted model and a small project for the tests of the work without a window */
import type {
  AgentToolResult,
  QuestionCardAnswer,
  QuestionSurfaceView,
} from '@genoffice/agent-core'
import { defaultAiSettings, type AiStreamChunk, type AiStreamRequest } from '@genoffice/ai-provider'
import type { WorkFormat } from '@genoffice/project-store/work-api'
import { vi } from 'vitest'
import type { AiTurnCaller } from '../../../docs/src/main/ai-turn'
import { reviserOver } from '../../src/main/projects/bundle/revise/reviser'
import type { OpenedReading } from '../../src/main/projects/work/reading'
import { createRunner, type RunnerDeps } from '../../src/main/projects/work/runner'
import type { DocumentJob, MakeDeps, RunReport, RunTurn } from '../../src/main/projects/work/types'
import { createTextWriter } from '../../src/main/projects/work/writers/text'
import { SameThread } from './bundle-reader'

export interface FakeTurn {
  request: AiStreamRequest
  caller: AiTurnCaller
  signal: AbortSignal
  emit(chunk: Omit<AiStreamChunk, 'requestId'>): void
  /** A tool call as an ordinary provider sends it */
  call(name: string, input: Record<string, unknown>): void
  /** A tool call an agent program waits for */
  live(name: string, input: Record<string, unknown>): Promise<AgentToolResult>
  /** Resolves when the turn is cut off */
  hang(): Promise<void>
}
export type Step = (turn: FakeTurn) => void | Promise<void>

/** Plays one step per turn; like `runAiTurn`, a turn ends with `done` unless the step sent an error */
export function scripted(steps: Step[]) {
  const requests: AiStreamRequest[] = []
  const callers: AiTurnCaller[] = []
  let active = 0
  let ids = 0
  const runTurn: RunTurn = async (request, caller) => {
    requests.push(structuredClone(request))
    callers.push(caller)
    active++
    const controller = new AbortController()
    const unwatch = caller.watch(controller)
    let ended = false
    let agent = false
    const emit: FakeTurn['emit'] = (chunk) => {
      ended ||= chunk.type === 'error' || chunk.type === 'done'
      caller.send({ requestId: request.requestId, ...chunk })
    }
    const step = steps.shift()
    try {
      if (!step) throw new Error('the script has no turn left')
      await step({
        request,
        caller,
        signal: controller.signal,
        emit,
        call: (name, input) =>
          emit({ type: 'tool-call', toolCall: { id: `c${++ids}`, name, input } }),
        live: (name, input) => {
          agent = true
          return caller.runAcpTool({ id: `c${++ids}`, name, input }, controller.signal)
        },
        hang: () =>
          controller.signal.aborted
            ? Promise.resolve()
            : new Promise((resolve) =>
                controller.signal.addEventListener('abort', () => resolve(), { once: true }),
              ),
      })
      if (!ended)
        emit({ type: 'done', ...(agent && !controller.signal.aborted ? { acpNative: true } : {}) })
    } finally {
      unwatch()
      active--
    }
  }
  return { runTurn, requests, callers, active: () => active, left: () => steps.length }
}

export const say =
  (text: string): Step =>
  ({ emit }) =>
    emit({ type: 'delta', text })

export const call =
  (name: string, input: Record<string, unknown>): Step =>
  (turn) =>
    turn.call(name, input)

export const write = (content: string, more = false): Step =>
  call('write_document', { content, more })

export const card = (...labels: string[]) => ({
  version: '1.0',
  createSurface: {
    surfaceId: 's',
    components: [
      { id: 'root', component: 'Column', children: labels.map((_, i) => `q${i}`) },
      ...labels.map((label, i) => ({
        id: `q${i}`,
        component: 'TextField',
        label,
        value: { '@path': `/q${i}` },
      })),
    ],
    dataModel: Object.fromEntries(labels.map((_, i) => [`q${i}`, ''])),
  },
})

export const submit = (answers: Record<string, string>): QuestionCardAnswer => ({
  kind: 'submit',
  answers,
  decideForMe: [],
})

/** Results the model was given in the last message of a request */
export const toolOutputs = (request: AiStreamRequest | undefined): string[] => {
  const last = request?.messages.at(-1)
  return last?.role === 'tool' ? last.results.map((result) => result.output) : []
}

export function fakeReading(files: Record<string, string>) {
  const closed = vi.fn()
  const calls: string[] = []
  const tool = (name: string, properties: Record<string, unknown> = {}) => ({
    name,
    description: name,
    inputSchema: { type: 'object', properties },
  })
  const opened: OpenedReading = {
    reading: {
      systemPrompt: '## Project folder\nTHE PROJECT',
      tools: [
        tool('project_list_files'),
        tool('project_search'),
        tool('project_read', { path: { type: 'string' } }),
        // a panel has this one; a run without a window must not get it
        tool('project_remember'),
      ],
      executeTool: async ({ name, input }) => {
        calls.push(name)
        if (name !== 'project_read') return { output: Object.keys(files).join('\n'), summary: name }
        const text = files[String(input.path)]
        return text === undefined
          ? { output: 'does not exist', isError: true, summary: name }
          : { output: text, summary: name }
      },
    },
    close: closed,
  }
  return { opened, closed, calls }
}

export const keySettings = () => ({
  ...defaultAiSettings(),
  provider: 'anthropic' as const,
})

export const texts = { noApiKey: () => 'no key', noModel: () => 'no model' }

/** A converter that answers only to a stop */
export const untilStopped = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true })
  })

export function fakeMake(extra: Partial<MakeDeps> = {}) {
  const bytes = (text: string) => new TextEncoder().encode(text)
  const make = {
    cli: { run: vi.fn() },
    docxFromMarkdown: vi.fn(async (markdown: string) => bytes(`docx:${markdown}`)),
    hangulFromDocx: vi.fn(async (docx: Uint8Array, format: 'hwp' | 'hwpx') =>
      bytes(`${format}:${new TextDecoder().decode(docx)}`),
    ),
    withTempDir: vi.fn(),
    alone: vi.fn(<T>(build: () => Promise<T>) => build()),
    ...extra,
  }
  return make as typeof make & MakeDeps
}

export const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

export function fakeReport(extra: Partial<RunReport> = {}) {
  const steps: string[] = []
  const drafts: unknown[] = []
  const reads: string[] = []
  const asked: QuestionSurfaceView[] = []
  const report: RunReport = {
    step: (step, file) => void steps.push(file ? `${step} ${file}` : step),
    read: async (path) => void reads.push(path),
    draft: async (draft) => void drafts.push(structuredClone(draft)),
    ask: async (view) => {
      asked.push(view)
      return { kind: 'skip' }
    },
    ...extra,
  }
  return { report, steps, drafts, reads, asked }
}

export const jobOf = (extra: Partial<DocumentJob> = {}): DocumentJob => ({
  id: 'd1',
  projectId: 'p1' as DocumentJob['projectId'],
  name: '운영 계획서.md',
  format: 'md',
  what: 'Write the plan of the hike.',
  said: '등반 대회 문서를 만들어 줘',
  from: ['작년 계획서.md'],
  values: ['행사 날짜: 2027-03-21'],
  ai: null,
  answered: [],
  ...extra,
})

const noWriter = () => {
  throw new Error('not in these tests')
}

export function runnerOf(
  model: { runTurn: RunTurn },
  extra: Partial<RunnerDeps> & { files?: Record<string, string> } = {},
) {
  const { files, ...deps } = extra
  const project = fakeReading(files ?? { '작년 계획서.md': '작년에는 40명이 갔다.' })
  const make = fakeMake()
  const run = createRunner({
    runTurn: model.runTurn,
    texts,
    settings: keySettings,
    openReading: async () => project.opened,
    siblings: () => [],
    writers: {
      md: createTextWriter('md'),
      docx: createTextWriter('docx'),
      hwpx: createTextWriter('hwpx'),
      hwp: createTextWriter('hwp'),
      xlsx: noWriter,
      pptx: noWriter,
    } satisfies Record<WorkFormat, unknown>,
    make,
    baseOf: async () => ({ cannot: 'gone' }),
    stillMay: async () => null,
    reviser: reviserOver(new SameThread()),
    ...deps,
  })
  return { run, project, make }
}
