/** Asking for changes in documents that exist: what is taken, what the plan says, how it starts */
import { linkSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setAppChoiceSource } from '@genoffice/electron-utils/app-choice'
import type { RequestedDocument } from '@genoffice/project-store/work-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LandAsk } from '../src/main/projects/bundle/revisions'
import { landed, WorkApp } from './helpers/work-app'
import { edits } from './work-world'

let app: WorkApp
beforeEach(async () => {
  app = await WorkApp.open({
    'report.docx': 'x',
    'sub/plan.md': 'the plan',
    'sub/budget.xlsx': 'x',
    'notes.txt': 'x',
    '.hidden.md': 'x',
  })
})
afterEach(async () => {
  setAppChoiceSource(null)
  await app.end()
})

type Given = (string | Partial<RequestedDocument>)[]
const edit = (path: string, more = {}) => ({ how: 'edit', path, format: '', ...more })
const copy = (path: string, name: string, more = {}) => ({
  ...{ how: 'copy', path, name, format: '' },
  ...more,
})
const why = async (documents: Given): Promise<string> => {
  const result = await app.request(documents)
  if (result.status !== 'invalid') throw new Error(`it was taken: ${result.status}`)
  return result.why
}
const change = async (edit: object) => {
  const { id: planId } = await app.plan()
  return app.work.service.editPlan(app.id, planId, edit as never)
}

describe('a request for documents that exist', () => {
  it('takes changes and copies by the path on disk, each named and made as its base', async () => {
    const what = `Lunch is a buffet.\n${'And more of it. '.repeat(10)}`
    const result = await app.request([
      edit('.\\sub/plan.md', {
        summary: ' Lunch is\na buffet ',
        from: ['sub/plan.md', 'report.docx'],
      }),
      copy('report.docx', 'Report 2027.pdf', { format: 'hwpx', what, after: ['sub/plan.md'] }),
      copy('report.docx', 'Report 2028', { after: ['plan'] }),
      { name: 'New', after: ['Report 2028'] },
    ])
    expect(result).toEqual({ status: 'planned', count: 4 })
    const plan = await app.plan()
    const [first, second, third, last] = plan.documents
    expect(first).toEqual({
      ...{ id: first!.id, how: 'edit', base: 'sub/plan.md', summary: 'Lunch is a buffet' },
      ...{ name: 'plan.md', format: 'md', from: ['report.docx'], after: [] },
    })
    expect(second).toMatchObject({
      ...{ how: 'copy', base: 'report.docx', name: 'Report 2027.pdf.docx', format: 'docx' },
      ...{ from: [], after: [first!.id] },
    })
    expect(second!.summary).toMatch(/^Lunch is a buffet\. And more.*…$/)
    expect(Array.from(second!.summary!).length).toBeLessThanOrEqual(80)
    expect(third!.after).toEqual([first!.id])
    expect(last).not.toHaveProperty('how')
    expect(last!.after).toEqual([third!.id])
    expect(plan).not.toHaveProperty('cannot')
  })

  it.each([
    ['another way', [{ ...edit('report.docx'), how: 'delete' }], /new, edit or copy/],
    ['no path', [{ how: 'edit' }], /which document to edit/],
    ['a path for a new one', [{ name: 'A', path: 'report.docx' }], /has a path, but how is new/],
    ['one document twice', [edit('sub/plan.md'), edit('./sub/plan.md')], /changed twice/],
    ['a hidden file', [edit('.hidden.md')], /".hidden.md" in path is no file/],
    ['a file outside', [edit('../x.md')], /in path is no file/],
    ['a file that is not there', [copy('gone.md', 'A')], /in path is no file/],
    ['a copy without a name', [copy('report.docx', '')], /not a file name|needs a name/],
    ['a copy called as its base', [copy('report.docx', 'REPORT')], /name of its own/],
    ['a name twice', [copy('report.docx', 'A'), { name: 'a', format: 'docx' }], /asked for twice/],
    ['nothing to change', [edit('report.docx', { what: ' ' })], /what is to be different/],
    [
      'a name that fits two',
      [edit('sub/plan.md'), copy('report.docx', 'plan'), { name: 'A', after: ['plan'] }],
      /can be several/,
    ],
    [
      'a circle over all kinds',
      [edit('sub/plan.md', { after: ['A'] }), { name: 'A', after: ['sub/plan.md'] }],
      /wait for each other/,
    ],
  ] as [string, Given, RegExp][])(
    'with %s is refused, and nothing is read',
    async (_w, given, reason) => {
      const mayChange = vi.spyOn(app, 'mayChange')
      expect(await why(given)).toMatch(reason)
      expect(mayChange).not.toHaveBeenCalled()
      expect(app.work.service.open(app.id)).toMatchObject({ plan: null, documents: [] })
    },
  )

  it('of a file the person keeps from AIs is refused like one that is not there', async () => {
    await app.guide.addIgnore(app.id, 'sub/')
    expect(await why([edit('sub/plan.md')])).toMatch(/is no file of the project you can see/)
  })

  it('waits for the person even when the project does not ask; only copies and new ones do not', async () => {
    app.work.service.setSettings(app.id, { ask: false })
    expect(await app.request([edit('sub/plan.md')])).toEqual({ status: 'planned', count: 1 })
    expect(app.turns).toEqual([])
    await app.work.service.discardPlan(app.id)
    expect(await app.request([copy('sub/plan.md', 'B'), 'A'])).toMatchObject({ status: 'started' })
  })

  it('may change a document whose editor is off, but makes no copy of it', async () => {
    setAppChoiceSource(() => ({ off: ['docs'], aiFeatures: true, locked: false }))
    expect(await why([copy('report.docx', 'A')])).toMatch(/turned off/)
    expect(await app.request([edit('report.docx')])).toMatchObject({ status: 'planned' })
  })
})

describe('a document that cannot be changed', () => {
  it('is in the plan with its reason, the AI is told, and the rest can start', async () => {
    app.mayChange = async (path) => (path === 'report.docx' ? 'tracked' : null)
    linkSync(join(app.root, 'sub', 'plan.md'), join(app.base, 'elsewhere.md'))
    const result = await app.request([
      edit('report.docx'),
      edit('notes.txt'),
      copy('sub/plan.md', 'B'),
      { name: 'A', after: ['report.docx'] },
    ])
    const cannot = [
      { path: 'report.docx', how: 'edit', why: 'tracked' },
      { path: 'notes.txt', how: 'edit', why: 'unsupported' },
      { path: 'sub/plan.md', how: 'copy', why: 'linked-file' },
    ]
    expect(result).toEqual({ status: 'planned', count: 1, cannot })
    const plan = await app.plan()
    expect(plan.cannot).toMatchObject(cannot)
    expect(Object.keys(plan.cannot![0]!).sort()).toEqual(['how', 'id', 'path', 'why'])
    // nothing waits for one that is not changed
    expect(plan.documents).toMatchObject([{ name: 'A.md', after: [] }])
    expect(await app.startPlan()).toEqual({ status: 'ok' })
    await app.until(() => app.disk('A.md'))
  })

  it('alone leaves nothing to start', async () => {
    app.mayChange = async () => 'hides'
    expect(await app.request([edit('report.docx')])).toMatchObject({ count: 0 })
    expect(await app.startPlan()).toEqual({ status: 'gone' })
    expect((await app.plan()).cannot).toHaveLength(1)
    expect(app.turns).toEqual([])
  })

  it('that is a reference goes up into the plan once the person makes it, and is looked at again', async () => {
    app.references.add('report.docx').add('sub/plan.md')
    await app.request([edit('report.docx'), edit('sub/plan.md'), copy('report.docx', 'B')])
    expect((await app.plan()).documents.map(({ name }) => name)).toEqual(['B.docx'])

    const { plan } = await change({ move: 'report.docx' })
    expect(plan!.documents).toMatchObject([
      { name: 'B.docx' },
      { name: 'report.docx', how: 'edit', base: 'report.docx' },
    ])
    expect(plan!.cannot).toMatchObject([{ path: 'sub/plan.md', why: 'reference' }])

    app.mayChange = async () => 'tracked'
    const again = await change({ move: 'sub/plan.md' })
    expect(again.plan!.cannot).toMatchObject([{ path: 'sub/plan.md', why: 'tracked' }])
    // only a reference can be moved, and only one the plan names
    expect(await change({ move: 'sub/plan.md' })).toMatchObject({ gone: true })
    expect(await change({ move: 'notes.txt' })).toMatchObject({ gone: true })
  })

  it('that cannot be moved stays where it is', async () => {
    app.setRoles = async () => ({ status: 'unwritable' })
    app.references.add('report.docx')
    await app.request([edit('report.docx')])
    const { plan, failed } = await change({ move: 'report.docx' })
    expect(failed).toBe(true)
    expect(plan!.cannot).toMatchObject([{ path: 'report.docx', why: 'reference' }])
  })

  it('since the plan was made stops the start, and the person sees which one', async () => {
    await app.request([edit('report.docx'), edit('sub/plan.md'), 'A'])
    const { documents } = await app.plan()
    await change({ remove: documents[1]!.id })
    app.references.add('report.docx').add('sub/plan.md')
    expect(await app.startPlan()).toEqual({ status: 'changed' })
    const plan = await app.plan()
    // the one that was taken off is not looked at
    expect(plan.cannot).toMatchObject([{ path: 'report.docx', why: 'reference' }])
    expect(plan.documents.map(({ name }) => name)).toEqual(['A.md'])
    expect(app.turns).toEqual([])
    expect(await app.startPlan()).toEqual({ status: 'ok' })
  })
})

describe('copying or writing anew', () => {
  it('is the person’s to pick, back and forth, and a new one is only written from the document', async () => {
    await app.request([copy('sub/plan.md', 'B', { from: ['report.docx'] }), edit('report.docx')])
    const { documents } = await app.plan()
    const way = (how: string, id = documents[0]!.id) => change({ way: { id, how } })
    const asNew = await way('new')
    expect(asNew.plan!.documents[0]).toMatchObject({
      ...{ how: 'new', base: 'sub/plan.md', from: ['sub/plan.md', 'report.docx'] },
    })
    const asCopy = await way('copy')
    expect(asCopy.plan!.documents[0]).toEqual(documents[0])
    expect(await way('new', documents[1]!.id)).toMatchObject({ gone: true })

    await way('new')
    await change({ remove: documents[1]!.id })
    app.mayChange = async () => 'tracked'
    expect(await app.startPlan()).toEqual({ status: 'ok' })
    const [job] = app.documents()
    expect(job).toMatchObject({ name: 'B.md', from: ['sub/plan.md', 'report.docx'] })
    expect(job).not.toHaveProperty('how')
    expect(job).not.toHaveProperty('base')
    await app.until(() => app.disk('B.md'))
  })
})

describe('changes that are made when the app starts again', () => {
  const job = (more = {}) => ({
    ...{ ...edits(['a=sub/plan.md']).documents[0]!, format: 'md', place: 0, ai: null },
    ...{ state: { kind: 'waiting' }, begun: true, answered: [], read: [] },
    ...{
      draft: { changes: [{ at: 2, text: 'A buffet.' }] },
      ready: { said: 'It is a buffet now.' },
    },
    ...more,
  })
  const launchWith = async (jobs: object[]) => {
    const { chatId } = await app.say('change it')
    // a chat gets its file with its first answer
    const ref = { projectId: app.id, chatId }
    await app.chats.append(
      { ...ref, role: 'assistant', text: 'You see the plan.' },
      { editor: 'home', docPath: null },
    )
    await app.work.close()
    const dir = join(app.userData, 'project-work')
    mkdirSync(dir, { recursive: true })
    const order = { id: 'o', at: 1, chatId, said: 'change it', values: [], jobs }
    writeFileSync(
      join(dir, `${app.id}.json`),
      JSON.stringify({ version: 1, projectId: app.id, plan: null, orders: [order] }),
    )
    await app.launch()
  }

  it('go in without an AI, and the chats hear of it', async () => {
    const asks: LandAsk[] = []
    app.land = async (ask) => {
      asks.push(ask)
      return landed('sub/plan.md', 4, 1)
    }
    await launchWith([job()])
    expect(app.standing()).toEqual({ 'plan.md': 'stopped: app-closed' })
    app.isAiOn = false
    expect(await app.work.service.resume(app.id)).toEqual({ status: 'ok' })
    await app.until(() => app.standing()['plan.md'] === 'done')
    expect(asks).toMatchObject([
      { path: 'sub/plan.md', workId: 'a', changes: [{ at: 2, text: 'A buffet.' }] },
    ])
    await app.untilNotes(1)
    const [note] = await app.notes()
    expect(note).toEqual({ note: 'changed', id: 'a', path: 'sub/plan.md', made: 4, left: 1 })
    const chat = (await app.chats.listChats(app.id)).find(({ title }) => title === 'plan.md')
    expect(await app.messages(chat!.id)).toMatchObject([
      { role: 'user', text: 'change it' },
      { role: 'assistant', text: 'It is a buffet now.' },
    ])
    expect(app.turns).toEqual([])
  })

  it('do not open the gate for the others', async () => {
    await launchWith([
      job(),
      job({
        id: 'b',
        base: 'report.docx',
        name: 'report.docx',
        ready: undefined,
        draft: undefined,
      }),
    ])
    app.isAiOn = false
    expect(await app.work.service.resume(app.id)).toEqual({ status: 'ai-off' })
    await app.until(() => app.standing()['plan.md'] === 'done')
    expect(app.standing()['report.docx']).toBe('stopped: app-closed')
  })

  it('wait with a line in the chat, and go in when the document is saved', async () => {
    let isSaved = false
    app.land = async () => (isSaved ? landed('sub/plan.md', 0) : { status: 'wait', for: 'unsaved' })
    await launchWith([job()])
    await app.work.service.resume(app.id)
    await app.untilNotes(1)
    expect(await app.notes()).toEqual([{ note: 'waits', id: 'a', name: 'plan.md', for: 'unsaved' }])
    expect(await app.work.now(app.id)).toMatchObject([
      { base: 'sub/plan.md', state: { kind: 'waiting', for: { how: 'unsaved', ready: true } } },
    ])
    isSaved = true
    app.work.documentFreed()
    await app.untilNotes(2)
    expect((await app.notes())[1]).toMatchObject({ note: 'changed', made: 0, left: 0 })
  })
})
