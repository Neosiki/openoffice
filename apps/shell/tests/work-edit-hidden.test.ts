/** What a person hides or shuts away while a run goes on does not go to the AI any more */
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { QUESTION_CARD_CATALOG_ID } from '@genoffice/agent-core'
import type { RequestedDocument } from '@genoffice/project-store/work-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atomicWriteFile } from '../src/main/atomic-write'
import { Bases } from '../src/main/projects/work/bases'
import { editJob } from './helpers/work-edit'
import { WorkApp, type Turn } from './helpers/work-app'

const PLAN = '# Plan\n\nThe pay is 91234.\n\nWe meet at Town Hall.\n'
const HIDDEN = PLAN.replace(
  '91234',
  '<span class="redact-span" data-redaction="" data-label="pay">91234</span>',
)
const card = {
  version: '1.0',
  createSurface: {
    ...{ surfaceId: 'missing', catalogId: QUESTION_CARD_CATALOG_ID },
    components: [
      { id: 'root', component: 'Column', children: ['title', 'place'] },
      { id: 'title', component: 'Text', text: 'Not in the files' },
      {
        ...{ id: 'place', component: 'TextField', label: 'Where?', variant: 'shortText' },
        value: { '@path': '/place' },
      },
    ],
    dataModel: { place: '' },
  },
}
const edit = { how: 'edit', path: 'plan.md', summary: 'a hall', format: '' } as const
const copy = { how: 'copy', path: 'plan.md', name: '2027', format: '' } as const

let app: WorkApp
beforeEach(async () => {
  app = await WorkApp.open({ 'plan.md': PLAN, 'source.md': 'The fee is 91234.\n' })
  app.hasRealDocuments = true
})
afterEach(() => app.end())

const at = (path: string) => join(app.root, path)
const save = async (path: string, text: string) => {
  writeFileSync(at(path), text)
  await app.service.documentSaved(at(path))
}
const ignore = (path: string) => {
  mkdirSync(at('.ieumoffice'), { recursive: true })
  writeFileSync(at('.ieumoffice/ignore'), `${path}\n`)
}
const isOver = () => app.documents().every(({ state }) => ['done', 'stopped'].includes(state.kind))
/** Each step is one turn of the model */
const steps = (...all: ((turn: Turn) => void | Promise<void>)[]) => {
  let n = 0
  app.model = (turn) => (all[n++] ?? ((late) => late.say('ok')))(turn)
}
const asks = (turn: Turn) => turn.call('ask_questions', card)
const reads = (turn: Turn) => turn.call('read_document', {})
const finishes = (turn: Turn) =>
  turn.call('change_document', { changes: [{ at: 3, text: 'changed' }], done: true })

/** One new document begins without a plan; one that is there never does */
const begin = async (document: Partial<RequestedDocument>) => {
  await app.request([document])
  if (document.how === 'edit') await app.startPlan()
}

/** The run asks its question first; `meanwhile` happens before the person answers it */
async function answered(document: Partial<RequestedDocument>, meanwhile: () => unknown) {
  await begin(document)
  await app.until(() => app.happened('asking').length === 1)
  await meanwhile()
  const [{ id }] = app.documents() as [{ id: string }]
  await app.work.service.answer(app.id, id, { kind: 'submit', answers: { place: 'the hall' } })
  await app.until(isOver)
}

describe.each([edit, copy])('a run that waited for an answer ($how)', (document) => {
  it.each([
    ['hides', () => save('plan.md', HIDDEN)],
    ['hidden-file', () => ignore('plan.md')],
    ['gone', () => rmSync(at('plan.md'))],
  ] as const)('stops with the reason, and nothing is read any more: %s', async (why, meanwhile) => {
    steps(asks, reads, finishes)
    await answered(document, meanwhile)
    const stop = why === 'gone' ? { why } : { why: 'cannot', cannot: why }
    expect(app.documents()[0]!.state).toMatchObject({ kind: 'stopped', stop })
    expect(app.sent()).not.toContain('91234')
    expect(app.turns).toHaveLength(1)
    expect(app.disk('2027.md')).toBeNull()
  })

  it('goes on when the person only wrote on', async () => {
    steps(asks, reads, finishes)
    await answered(document, () => save('plan.md', `${PLAN}\nBring a cup.\n`))
    expect(app.documents()[0]!.state).toMatchObject({ kind: 'done' })
    const [name, text] =
      document.how === 'edit'
        ? ['plan.md', `${PLAN}\nBring a cup.\n`]
        : // a copy is made of what was read
          ['2027.md', PLAN]
    expect(app.disk(name)).toBe(text.replace('We meet at Town Hall.', 'changed'))
  })

  it('stops when something is hidden while the last changes are made', async () => {
    steps(async (turn) => {
      await save('plan.md', HIDDEN)
      finishes(turn)
    })
    await begin(document)
    await app.until(isOver)
    const stop = { why: 'cannot', cannot: 'hides' }
    expect(app.documents()[0]!.state).toMatchObject({ kind: 'stopped', stop })
    expect(app.disk('2027.md')).toBeNull()
  })
})

it('a copy that is made is not written once its pattern hides something', async () => {
  steps(finishes, async (turn) => {
    await save('plan.md', HIDDEN)
    turn.say('made')
  })
  await begin(copy)
  await app.until(isOver)
  const stop = { why: 'cannot', cannot: 'hides' }
  expect(app.documents()[0]!.state).toMatchObject({ kind: 'stopped', stop })
  expect(app.disk('2027.md')).toBeNull()
})

it('a document that has another name by now is followed', async () => {
  steps(asks, reads, finishes)
  await answered(edit, async () => {
    renameSync(at('plan.md'), at('new.md'))
    await app.service.moved(at('plan.md'), at('new.md'))
    // the app tells of a rename after the file has moved
    setTimeout(() => void app.work.moved(at('plan.md'), at('new.md')), 200)
  })
  expect(app.documents()[0]!.state).toMatchObject({ kind: 'done', path: 'new.md' })
  expect(app.disk('new.md')).toContain('changed')
})

it('a source is read as it is now: what is hidden in it is withheld, and an ignored one refused', async () => {
  const readsSource = (turn: Turn) => turn.call('project_read', { path: 'source.md' })
  steps(asks, readsSource, async (turn) => {
    ignore('source.md')
    readsSource(turn)
  })
  await answered(edit, () =>
    save('source.md', 'The fee is <span data-redaction="" data-label="fee">91234</span>.\n'),
  )
  const [, , hidden, ignored] = app.turns.map(({ results }) => results?.[0])
  expect(hidden).toContain('{{fee}}')
  expect(ignored).not.toContain('The fee')
  expect(app.sent()).not.toContain('91234')
})

describe('whether a document may still be read', () => {
  const job = editJob('md', { base: 'plan.md' })
  let looks: number
  let views: ({ refused: 'locked' } | { hash: string; lines: [] })[]
  let bases: Bases
  beforeEach(() => {
    ;[looks, views] = [0, []]
    bases = new Bases({
      ...{ dir: join(app.userData, 'bases'), writeFile: atomicWriteFile },
      rootOf: () => app.root,
      pathNow: ({ base }) => base,
      mayChange: async () => (looks++, null),
      isVisible: async () => true,
      reviser: { view: async () => views.shift() ?? { hash: 'h', lines: [] } },
      after: (_ms, call) => setTimeout(call, 0),
      log: () => {},
    })
  })

  it('is looked at in full only after a save', async () => {
    await bases.baseOf(job)
    looks = 0
    expect([await bases.stillMay(job), await bases.stillMay(job)]).toEqual([null, null])
    expect(looks).toBe(0)
    writeFileSync(at('plan.md'), `${PLAN}more`)
    expect([await bases.stillMay(job), await bases.stillMay(job)]).toEqual([null, null])
    expect(looks).toBe(1)
  })

  it('is a no while nobody can read it', async () => {
    const locked = { refused: 'locked' } as const
    views = [locked, locked]
    expect(await bases.stillMay(job)).toBeNull()
    views = Array.from({ length: 9 }, () => locked)
    writeFileSync(at('plan.md'), `${PLAN}more`)
    expect(await bases.stillMay(job)).toBe('locked')
  })
})
