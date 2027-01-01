import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkStop } from '@genoffice/project-store/work-api'
import {
  createAttention,
  createStayAwake,
  type SystemNotice,
} from '../src/main/projects/work/attention'
import type { WorkEvent } from '../src/main/projects/work/events'
import { LIMIT, pause } from './work-world'

/** What the person is told about work they do not see */

const from = { projectId: 'p1', chatId: 'chat' }
const asking = (name: string): WorkEvent => ({ ...from, kind: 'asking', id: name, name, count: 2 })
const stopped = (ids: string[], stop: WorkStop = LIMIT, chatId = 'chat'): WorkEvent => ({
  ...{ projectId: 'p1', chatId, kind: 'stopped' },
  ...{ stop, ids },
})
const finished = (made: string[]): WorkEvent => ({
  ...{ ...from, kind: 'finished', made, drive: false },
  said: 'the secret message',
  answer: 'the secret answer',
})

let isInFront: boolean
let lookedAt: string[]
let doNotify: boolean
let name: () => Promise<string | null>
let marks: Set<string>
let notices: SystemNotice[]
const show = vi.fn()

const attention = () =>
  createAttention({
    isInFront: () => isInFront,
    lookedAt: () => lookedAt,
    mark: (id, isOn) => void (isOn ? marks.add(id) : marks.delete(id)),
    settings: () => ({ notify: doNotify }),
    projectName: () => name(),
    documentName: (_projectId, id) => (id === 'gone' ? null : `${id}.docx`),
    notify: (notice) => notices.push(notice),
    show,
    lang: () => 'en',
    log: (_message, error) => {
      throw error
    },
  })

beforeEach(() => {
  isInFront = false
  lookedAt = []
  doNotify = true
  name = async () => 'Sports day'
  marks = new Set()
  notices = []
  show.mockClear()
})

describe('the mark on the tab', () => {
  it.each([
    ['a question', asking('plan')],
    ['a stop', stopped(['plan'])],
    ['all made', finished(['plan.docx'])],
  ])(
    'is put on for %s, also while the app is in front, and goes when the tab is seen',
    (_, event) => {
      isInFront = true
      lookedAt = ['p2']
      const signs = attention()
      signs.happened(event)
      signs.looked()
      expect([...marks]).toEqual(['p1'])
      lookedAt = ['p1']
      signs.looked()
      expect([...marks]).toEqual([])
    },
  )

  it('is not put on a tab the person is looking at', () => {
    lookedAt = ['p1']
    attention().happened(asking('plan'))
    expect(marks.size).toBe(0)
  })

  it('stays off for what is no news: a start, one document of several', () => {
    const signs = attention()
    signs.happened({ ...from, kind: 'started', count: 2 })
    signs.happened({ ...from, kind: 'made', path: 'plan.docx' } as WorkEvent)
    signs.happened({ ...from, kind: 'waits', id: 'a', name: 'plan.docx', for: 'unsaved' })
    expect(marks.size).toBe(0)
  })
})

describe('a system notification', () => {
  it('is shown for each question, with the project and the document, and leads to it', async () => {
    const signs = attention()
    signs.happened(asking('plan'))
    signs.happened(asking('budget'))
    await pause()
    expect(notices.map(({ title, body }) => [title, body])).toEqual([
      ['Sports day', 'There are questions about plan.'],
      ['Sports day', 'There are questions about budget.'],
    ])
    notices[1]!.onClick()
    expect(show).toHaveBeenCalledWith('p1', 'question', 'budget')
  })

  it('is one for a stop, however many documents and conversations it stopped', async () => {
    const signs = attention()
    signs.happened(stopped(['a', 'b', 'gone']))
    signs.happened(stopped(['c', 'd', 'e'], LIMIT, 'other chat'))
    await pause()
    expect(notices.map(({ body }) => body)).toEqual(['Stopped: a.docx, b.docx, c.docx and 2 more'])
    notices[0]!.onClick()
    expect(show).toHaveBeenCalledWith('p1', 'documents', undefined)

    signs.happened(stopped(['f']))
    await pause()
    expect(notices.at(-1)!.body).toBe('Stopped: f.docx')
  })

  it('says that all is made, and nothing of what was written', async () => {
    attention().happened(finished(['plan.docx', 'more/budget.xlsx']))
    await pause()
    expect(notices.map(({ title, body }) => [title, body])).toEqual([
      ['Sports day', 'All new documents are made: plan.docx, budget.xlsx'],
    ])
  })

  it('calls no document new that was only changed', async () => {
    attention().happened({ ...finished(['plan.docx']), changed: 1 } as WorkEvent)
    await pause()
    expect(notices.map(({ body }) => body)).toEqual(['All documents are done: plan.docx'])
  })

  it.each(['person', 'ai-off', 'app-closed'] as const)(
    'is not shown for what the person just did (%s), nor is the mark',
    async (why) => {
      attention().happened(stopped(['plan'], { why }))
      await pause()
      expect(notices).toEqual([])
      expect(marks.size).toBe(0)
    },
  )

  it('is not shown while the app is in front, nor when the switch is off', async () => {
    isInFront = true
    attention().happened(asking('plan'))
    isInFront = false
    doNotify = false
    attention().happened(asking('plan'))
    attention().happened(stopped(['plan']))
    await pause()
    expect(notices).toEqual([])
    expect(marks.size).toBe(1)
  })

  it('is shown under the name of the app when the folder does not tell its own', async () => {
    name = () => Promise.reject(new Error('folder is gone'))
    attention().happened(stopped(['plan'], { why: 'folder' }))
    await pause()
    expect(notices[0]!.title).toBe('IeumOffice')
  })
})

describe('staying awake', () => {
  it('lasts as long as a document is written in a project that wants it', () => {
    let writing: string[] = []
    const isWanted: Record<string, boolean> = { p1: true, p2: false }
    const keepAwake = vi.fn()
    const awake = createStayAwake({
      writing: () => writing,
      settings: (id) => ({ stayAwake: isWanted[id]! }),
      keepAwake,
    })
    const after = (projects: string[]) => {
      writing = projects
      keepAwake.mockClear()
      awake.check()
      return keepAwake.mock.calls.flat()
    }
    expect(after([])).toEqual([])
    expect(after(['p2'])).toEqual([])
    expect(after(['p2', 'p1'])).toEqual([true])
    expect(after(['p1'])).toEqual([])
    isWanted.p1 = false
    expect(after(['p1'])).toEqual([false])
    isWanted.p1 = true
    expect(after(['p1'])).toEqual([true])
    expect(after([])).toEqual([false])

    after(['p1'])
    awake.end()
    expect(keepAwake).toHaveBeenLastCalledWith(false)
    expect(after(['p1'])).toEqual([])
  })
})
