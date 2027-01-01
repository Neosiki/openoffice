import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import type { SharedKind } from '@genoffice/project-store/bundle-api'
import type { PlannedDocument, WorkDocument, WorkStop } from '@genoffice/project-store/work-api'
import { formatValue } from '../src/renderer/src/project/format-value'
import { madeItems, toldBy, type RowItem } from '../src/renderer/src/project/work/made-items'
import { summaryOf } from '../src/renderer/src/project/work/notice-text'
import { plannedStarts } from '../src/renderer/src/project/work/plan-starts'
import { rawOf } from '../src/renderer/src/project/work/plan-value'
import { stopText } from '../src/renderer/src/project/work/stop-text'
import {
  fromText,
  joined,
  titleOf,
  workText,
  type WorkText,
} from '../src/renderer/src/project/work/work-text'
import { documentRow, sharedRow } from './helpers/fake-project-bundle'
import { documentAt, madeAt, PLANNED, workOf } from './helpers/fake-project-work'

const ko: WorkText = (key, params) => workText('ko', key, params)
const en: WorkText = (key, params) => workText('en', key, params)

describe('why a document that exists was stopped', () => {
  it('is said whether it was begun or not', () => {
    const tracked: WorkStop = { why: 'cannot', cannot: 'tracked' }
    expect(stopText(ko, tracked, false)).toContain('변경 내용 추적')
    expect(stopText(en, tracked, true)).toContain('tracked changes')
    expect(stopText(ko, { why: 'gone' }, false)).toBe('문서가 없어졌거나 앱 밖에서 옮겨졌습니다')
    // a reason of a newer app
    expect(stopText(en, { why: 'cannot', cannot: 'melted' as never }, true)).toContain("can't")
  })
})

describe('when a document of the plan starts', () => {
  const said = (documents: PlannedDocument[], oneByOne: boolean, behind = false) =>
    [...plannedStarts(documents, { oneByOne, behind })].map(([id, start]) =>
      [id, start.how, 'place' in start ? start.place : '', 'names' in start ? start.names : '']
        .flat()
        .filter(Boolean)
        .join(' '),
    )

  it('goes by the order one after another, a needed document first', () => {
    expect(said(PLANNED, true)).toEqual(['plan now', 'budget nth 2', 'notice nth 3', 'talk nth 4'])
    const [plan, budget, notice, talk] = PLANNED as [
      PlannedDocument,
      PlannedDocument,
      PlannedDocument,
      PlannedDocument,
    ]
    expect(said([talk, notice, plan, budget], true)).toEqual([
      'plan now',
      'notice nth 2',
      'budget nth 3',
      'talk nth 4',
    ])
  })

  it('goes by what each needs at the same time, and only by what is still in the plan', () => {
    expect(said(PLANNED, false)).toEqual([
      'plan now',
      'budget now',
      'notice after Plan.hwpx',
      'talk after Plan.hwpx Budget.xlsx',
    ])
    expect(said(PLANNED.slice(1), false)).toEqual([
      'budget now',
      'notice now',
      'talk after Budget.xlsx',
    ])
  })

  it('is behind what is being written already', () => {
    expect(said(PLANNED.slice(0, 2), true, true)).toEqual(['plan behind', 'budget nth 2'])
  })

  it('ends even with documents that wait for each other', () => {
    const circle = [
      { ...PLANNED[0]!, after: ['budget'] },
      { ...PLANNED[1]!, after: ['plan'] },
    ]
    expect(said(circle, true)).toEqual(['plan now', 'budget nth 2'])
  })
})

describe('the documents and the work in one list', () => {
  const made = [documentRow('Notes.docx'), documentRow('Plan.hwpx'), documentRow('Budget.xlsx')]
  const ids = (items: RowItem[]) =>
    items.map(({ id, document }) => `${id}${document ? ` ${document.path}` : ''}`)

  it('has open work first in the order of its plan, a made file once', () => {
    const work = workOf([
      madeAt('plan', true),
      documentAt('budget', { kind: 'writing', step: 'writing' }),
      madeAt('notice'),
    ])
    expect(ids(madeItems({ made: made.slice(0, 2), reference: [] }, work))).toEqual([
      'plan Plan.hwpx',
      'budget',
      'notice',
      'Notes.docx Notes.docx',
    ])
  })

  it('leaves the made ones of finished work where they stand', () => {
    const items = madeItems(
      { made, reference: [] },
      workOf([madeAt('budget'), madeAt('plan')], { progress: null }),
    )
    expect(ids(items)).toEqual(made.map(({ path }) => `${path} ${path}`))
    expect(items.map(toldBy)).toEqual(['document', 'new', 'new'])
  })

  it('has no line for a made file the person moved to the reference documents', () => {
    const items = madeItems(
      { made: [], reference: [documentRow('Plan.hwpx')] },
      workOf([madeAt('plan')]),
    )
    expect(items).toEqual([])
  })

  it('tells one thing of a line: what the document needs before that it is new', () => {
    const line = (document: Parameters<typeof documentRow>[1], work?: WorkDocument): RowItem => ({
      id: 'x',
      document: documentRow('Plan.hwpx', document),
      ...(work && { work }),
    })
    expect(toldBy(line({ state: { kind: 'old', count: 1 } }, madeAt('plan')))).toBe('document')
    expect(toldBy(line({ state: { kind: 'changed', count: 1 } }, madeAt('plan')))).toBe('document')
    expect(toldBy(line({}, madeAt('plan')))).toBe('new')
    expect(toldBy(line({}, madeAt('plan', true)))).toBe('document')
    expect(toldBy(line({}))).toBe('document')
    expect(toldBy({ id: 'x', work: documentAt('plan', { kind: 'asking', count: 1 }) })).toBe('work')
  })
})

describe('the line above the documents', () => {
  const said = (documents: WorkDocument[], patch = {}, aiOn = true) =>
    summaryOf(workOf(documents, patch), aiOn, 'en', en)
  const stopped = (id: string, stop: WorkStop, started = true) =>
    documentAt(id, { kind: 'stopped', stop, started })
  const waiting = (id: string) => documentAt(id, { kind: 'waiting' })
  const writing = (id: string, step: 'reading' | 'writing' = 'writing') =>
    documentAt(id, { kind: 'writing', step })

  it('stays the same through the steps of a document', () => {
    const rest = [madeAt('plan'), waiting('notice')]
    expect(said([...rest, writing('budget', 'reading')])).toEqual(
      said([...rest, writing('budget', 'writing')]),
    )
  })

  it('says how they are written, and one at a time when the connection allows no more', () => {
    const together = { settings: { ...workOf([]).settings, mode: 'together' } }
    const documents = [writing('plan'), waiting('budget')]
    expect(said(documents)!.sentences.join(' ')).toBe(
      '2 documents were handed over to the AI. They are written one after another.',
    )
    expect(said(documents, together)!.sentences[1]).toBe(en('runsTogether'))
    const held = documentAt('budget', { kind: 'waiting', for: { how: 'connection' } })
    expect(said([writing('plan'), held], together)!.sentences[1]).toBe(en('runsTurn'))
  })

  it('names the limit with its time while that is ahead, and offers another AI', () => {
    const limit = (resetsAt: number): WorkStop => ({
      why: 'limit',
      kind: 'rate-limit',
      provider: 'claude-code',
      resetsAt,
    })
    const ahead = said([madeAt('plan'), stopped('budget', limit(Date.now() + 3_600_000))])!
    expect(ahead).toMatchObject({ state: 'stopped', blocked: true })
    expect(ahead.sentences[0]).toMatch(/Claude subscription limit has been used up\. It resets at/)
    expect(ahead.sentences.slice(1)).toEqual(['1 document has stopped.', en('madeStay')])
    const over = said([stopped('budget', limit(Date.now() - 1))])!
    expect(over.sentences[0]).toBe('The Claude subscription limit has been used up.')
  })

  it('does not say of a ChatGPT limit that the plan is used up', () => {
    const [text] = said([
      stopped('plan', { why: 'limit', kind: 'rate-limit', provider: 'chatgpt' }),
    ])!.sentences
    expect(text).toContain('this app')
  })

  it('says that a document waits for one that has stopped', () => {
    const person: WorkStop = { why: 'person' }
    const all = said([stopped('plan', person), waiting('notice'), waiting('talk')])!
    expect(all).toMatchObject({ state: 'stopped', blocked: false })
    expect(all.sentences).toEqual([
      '1 document has stopped.',
      '2 are waiting for a document that has stopped.',
    ])
    const some = said([stopped('plan', person), writing('budget'), waiting('notice')])!
    expect(some.state).toBe('running')
    expect(some.sentences).toContain('1 is waiting for a document that has stopped.')
  })

  it('only waits when every document waits for an answer', () => {
    const asking = documentAt('plan', { kind: 'asking', count: 2 })
    expect(said([asking, waiting('notice')])!.state).toBe('asking')
    expect(said([asking, waiting('budget')])!.state).toBe('running')
  })

  it('says that AI is off, and nothing without open work', () => {
    expect(said([stopped('plan', { why: 'ai-off' })], {}, false)!.sentences).toEqual([
      'AI is turned off.',
      '1 document has stopped.',
    ])
    expect(said([madeAt('plan')], { progress: null })).toBeNull()
  })
})

describe('what the field of a value starts with', () => {
  it('is the proposed value, read back from its words in every language', () => {
    const values: [SharedKind, string | number, string][] = [
      ['date', '2027-03-13', '2027-03-13'],
      ['date', '2026-12-01', '2026-12-01'],
      ['time', '14:00', '14:00'],
      ['time', '00:05', '00:05'],
      ['time', '12:30', '12:30'],
      ['amount', 1_250_000, '1,250,000'],
      ['text', 'City hall, room 2', 'City hall, room 2'],
    ]
    for (const lang of LANGS) {
      for (const [kind, value, raw] of values) {
        const to = formatValue(kind, { value, currency: 'KRW' }, lang)
        const read = rawOf({ name: 'x', kind, now: 'old', to, currency: 'KRW' }, undefined, lang)
        expect(read, `${lang} ${kind} ${to}`).toBe(raw)
      }
    }
  })

  it('is the shared value while nothing else was proposed, and empty for words it cannot read', () => {
    const value = { sharedId: 'day', name: 'Date', kind: 'date', now: 'whatever' } as const
    expect(rawOf(value, sharedRow(), 'en')).toBe('2027-03-13')
    expect(rawOf({ ...value, to: 'some day in 2027' }, sharedRow(), 'en')).toBe('')
  })
})

describe('sentences about files', () => {
  it('have names without folder and extension', () => {
    expect(['old/Plan 2026.hwp', 'v1.2 notes.docx', '.env', 'README'].map(titleOf)).toEqual([
      'Plan 2026',
      'v1.2 notes',
      '.env',
      'README',
    ])
    expect(fromText(en, 'written', PLANNED[2]!.from)).toBe('Written anew from a, b and 1 more')
    expect([fromText(en, 'written', []), fromText(en, 'made', [])]).toEqual(['Written anew', null])
  })

  it('have the Korean particles that fit', () => {
    expect(fromText(ko, 'made', ['작년 예산안.xlsx'])).toBe('작년 예산안을 참고해 만듦')
    expect(fromText(ko, 'made', ['작년 운영 계획서.hwp'])).toBe('작년 운영 계획서를 참고해 만듦')
    const names = joined('ko', ['운영 계획서', '예산안'])
    expect(ko('startsAfter', { names })).toBe('운영 계획서와 예산안이 끝난 뒤')
    expect(ko('stepReading', { file: '작년 예산안.xlsx' })).toBe('작년 예산안.xlsx를 읽고 있습니다')
  })
})
