/** The one answer after the documents of a message are made */
import { runningAiJobCount } from '@genoffice/electron-utils/ai-activity'
import { afterEach, describe, expect, it } from 'vitest'
import { createClosing, type ClosingJob } from '../src/main/projects/work/closing'
import {
  call,
  fakeReading,
  keySettings,
  say,
  scripted,
  texts,
  toolOutputs,
  write,
  type Step,
} from './helpers/work-fakes'

const job: ClosingJob = {
  id: 'o1',
  projectId: 'p1' as ClosingJob['projectId'],
  ai: null,
  said: '문서를 만들고 예산 합계를 알려 줘',
  answer: 'The total of the budget.',
  documents: ['예산안.xlsx'],
}

function closing(steps: Step[], read = async (_path: string) => undefined as void) {
  const model = scripted(steps)
  const project = fakeReading({ '예산안.xlsx': '합계 480만 원' })
  const run = createClosing({
    runTurn: model.runTurn,
    texts,
    settings: keySettings,
    openReading: async () => project.opened,
  })
  return {
    model,
    project,
    go: (signal = new AbortController().signal) => run(job, { read }, signal),
  }
}

afterEach(() => {
  expect(runningAiJobCount()).toBe(0)
})

describe('the closing answer', () => {
  it('reads the finished documents and answers once', async () => {
    const reads: string[] = []
    const { model, project, go } = closing(
      [call('project_read', { path: '예산안.xlsx' }), say('합계는 480만 원입니다.')],
      async (path) => void reads.push(path),
    )
    expect(await go()).toEqual({ kind: 'said', text: '합계는 480만 원입니다.' })
    expect(reads).toEqual(['예산안.xlsx'])
    expect(model.requests[0]!.system).toContain('The total of the budget.')
    expect(model.callers[0]!.owner).toEqual({ taskId: 'o1' })
    expect(project.closed).toHaveBeenCalledOnce()
  })

  it('can only read, and starts no agent program', async () => {
    const { model, go } = closing([
      write('another document'),
      call('ask_questions', {}),
      say('그것은 할 수 없습니다.'),
    ])
    await go()
    expect(model.requests[0]!.tools?.map(({ name }) => name)).toEqual([
      'project_list_files',
      'project_search',
      'project_read',
    ])
    expect(toolOutputs(model.requests[1])).toEqual(['Unknown tool: write_document'])
    expect(toolOutputs(model.requests[2])).toEqual(['Unknown tool: ask_questions'])
    expect(model.requests.every((request) => request.interactive === undefined)).toBe(true)
  })

  it('stops with its reason, and an empty answer is none', async () => {
    const limit = closing([({ emit }) => emit({ type: 'error', errorCode: 'credits' })])
    expect(await limit.go()).toEqual({
      kind: 'stopped',
      stop: { why: 'limit', kind: 'credits', provider: 'anthropic' },
    })
    const empty = closing([() => undefined])
    expect(await empty.go()).toMatchObject({ kind: 'stopped', stop: { why: 'failed' } })
  })

  it('leaves nothing running when it is stopped', async () => {
    const controller = new AbortController()
    const { model, go } = closing([
      async (turn) => {
        queueMicrotask(() => controller.abort())
        await turn.hang()
      },
    ])
    expect(await go(controller.signal)).toEqual({ kind: 'stopped', stop: { why: 'person' } })
    expect(model.active()).toBe(0)
  })
})
