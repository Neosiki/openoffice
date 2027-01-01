/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import type { DocumentRow } from '@genoffice/project-store/bundle-api'
import type {
  WaitsForDocument,
  WorkNote,
  WorkState,
  WorkStop,
} from '@genoffice/project-store/work-api'
import { documentRow, snapshotOf } from './helpers/fake-project-bundle'
import { documentAt, editAt, madeAt, PLAN, toEdit, workOf } from './helpers/fake-project-work'
import { WorkPage } from './helpers/work-page'
import { projectTabText } from '../src/renderer/src/i18n/project-tab'
import { lineText } from '../src/renderer/src/project/work/line-text'
import { madeItems } from '../src/renderer/src/project/work/made-items'
import { editText, workText } from '../src/renderer/src/project/work/work-text'

/** The lines of documents that exist while the AI changes them, after that, and once a source changed */

const page = WorkPage.use()
const tx = (key: Parameters<typeof workText>[1], params?: Parameters<typeof workText>[2]) =>
  workText('en', key, params)
const edit = (key: Parameters<typeof editText>[1], params?: Parameters<typeof editText>[2]) =>
  editText('en', key, params)
const documents = (key: 'openDocument' | 'open' | 'confirm') =>
  projectTabText('en', 'documents', key)

const FILES = ['Notes.docx', 'Plan.hwpx', 'Budget.xlsx']
/** the project lists these, with what is known of them */
const files = (patch: Record<string, Partial<DocumentRow>> = {}) =>
  snapshotOf({ made: FILES.map((path) => documentRow(path, patch[path])) })
const show = async (
  work: ReturnType<typeof workOf>,
  patch?: Record<string, Partial<DocumentRow>>,
): Promise<void> => {
  page.bundle.snapshot = files(patch)
  await page.show(work)
}
const waits = (how: WaitsForDocument, ready = false): WorkState => ({
  kind: 'waiting',
  for: { how, ready },
})
const stopped = (stop: WorkStop, started = true): WorkState => ({ kind: 'stopped', stop, started })
const sub = (row: HTMLElement) => row.querySelector('.project-row-sub')?.textContent
const planRow = () => page.row('document:Plan.hwpx')
const changed = (count: number, left: number): Partial<DocumentRow> => ({
  changed: count || left,
  state: { kind: 'changed', count: count || left },
  byAi: { summary: 'Lunch is a buffet', left, onlyLeft: count === 0 },
})

describe('the line of a document that is changed', () => {
  it('is the one of its file, before the others, and goes back to its place', async () => {
    await show(
      workOf([
        editAt('budget', { kind: 'writing', step: 'writing' }),
        editAt('plan', waits('unsaved')),
      ]),
    )
    expect(page.rows()).toEqual([
      'document:Budget.xlsx',
      'document:Plan.hwpx',
      'document:Notes.docx',
    ])
    act(() => planRow().focus())
    await page.update(workOf([]))
    expect(page.rows()).toEqual(FILES.map((path) => `document:${path}`))
    expect(document.activeElement).toBe(planRow())
  })

  it.each<[WorkState, string, string[]]>([
    [{ kind: 'writing', step: 'thinking' }, edit('stepThinking'), ['Stop', '']],
    [{ kind: 'writing', step: 'reading', file: 'a/Old.docx' }, 'Reading Old.docx', ['Stop', '']],
    [{ kind: 'writing', step: 'writing' }, edit('stepWriting'), ['Stop', '']],
    [{ kind: 'writing', step: 'building' }, edit('stepBuilding'), ['Stop', '']],
    [stopped({ why: 'person' }), edit('stopPerson'), ['Go on', '']],
    [stopped({ why: 'app-closed' }), edit('stopClosed'), ['Go on', '']],
    [stopped({ why: 'person' }, false), tx('notStarted'), ['Go on', '']],
    [stopped({ why: 'gone' }), tx('stopGone'), ['Go on', '']],
    [stopped({ why: 'cannot', cannot: 'tracked' }), tx('cannotTracked'), ['Go on', '']],
    [stopped({ why: 'failed', reason: 'build' }), tx('cannotWrite'), ['Go on', '']],
    [waits('unsaved'), edit('startUnsaved'), ['Open document', '']],
    [waits('unsaved', true), edit('putUnsaved'), ['Open document', '']],
    [waits('detached'), edit('startDetached'), ['Open document', '']],
    [waits('recovery'), edit('startRecovery'), ['Open document', '']],
    [waits('ai-busy', true), edit('putAiBusy'), ['Open document', '']],
    [waits('held'), edit('startHeld'), ['Take off', '']],
    [waits('held', true), edit('putHeld'), ['Take off', '']],
    [waits('same-document'), edit('startSameDocument'), ['Take off', '']],
  ])('tells %o', async (state, text, buttons) => {
    await show(workOf([editAt('plan', state)]))
    expect(sub(planRow())).toBe(text)
    expect(page.buttons(planRow())).toEqual(buttons)
    for (const button of page.all('button', planRow())) {
      expect(button.getAttribute('aria-label')).toContain('Plan.hwpx')
    }
  })

  it('opens the document it waits for, and is taken off from its menu', async () => {
    await show(workOf([editAt('plan', waits('unsaved'))]))
    await page.click(page.button(documents('openDocument'), planRow()))
    expect(page.bundle.openDocument).toHaveBeenCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
    await page.click(page.one('[aria-haspopup="menu"]', planRow()))
    const [first, second] = page.all('[role="menuitem"]')
    expect([first!.textContent, second!.textContent]).toEqual([tx('takeOff'), documents('open')])
    page.work.remove.mockImplementation(async () => {
      page.work.snapshot = workOf([])
    })
    await page.click(first!)
    expect(page.work.remove).toHaveBeenCalledWith({ projectId: 'p1', id: 'plan' })
    expect(document.activeElement).toBe(planRow())
  })

  it('stops with the focus where it was', async () => {
    await show(workOf([editAt('plan', { kind: 'writing', step: 'writing' })]))
    page.work.stop.mockImplementation(async () => {
      page.work.snapshot = workOf([editAt('plan', stopped({ why: 'person' }))])
    })
    await page.click(page.button(tx('stop'), planRow()))
    expect(document.activeElement).toBe(planRow())
  })

  it('asks for an answer by Enter, though its file could be opened', async () => {
    await show(workOf([editAt('plan', { kind: 'asking', count: 1 })]))
    act(() => planRow().focus())
    await page.key('Enter')
    expect(page.title()).toBe('Plan.hwpx')
    expect(page.bundle.openDocument).not.toHaveBeenCalled()
  })

  it('is one line for the first of two jobs, and the second waits on its own', async () => {
    const second = { id: 'again', base: 'Plan.hwpx' }
    await show(
      workOf([
        editAt('plan', { kind: 'writing', step: 'writing' }),
        editAt('plan', waits('same-document'), second),
      ]),
    )
    expect(page.rows().slice(0, 2)).toEqual(['document:Plan.hwpx', 'work:again'])
    await page.update(
      workOf([
        editAt('plan', {
          ...{ kind: 'done', path: 'Plan.hwpx', seen: false },
          changed: { made: 1, left: 0 },
        }),
        editAt('plan', { kind: 'writing', step: 'writing' }, second),
      ]),
    )
    expect(page.rows()).toEqual([
      'document:Plan.hwpx',
      'document:Notes.docx',
      'document:Budget.xlsx',
    ])
    expect(planRow().textContent).toContain(edit('editing'))
  })

  it('still leads to changes of before that nobody checked', async () => {
    await show(workOf([editAt('plan', stopped({ why: 'person' }))]), { 'Plan.hwpx': changed(4, 0) })
    await page.click(page.button('4 changed places', planRow()))
    expect(page.bundle.changes).toHaveBeenCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
  })

  it('says that ready changes wait also while AI is off, and that the rest is off', async () => {
    page.turnAi(false)
    await show(workOf([editAt('plan', waits('unsaved', true)), editAt('budget', waits('unsaved'))]))
    expect(sub(planRow())).toBe(edit('putUnsaved'))
    expect(sub(page.row('document:Budget.xlsx'))).toBe(tx('aiIsOff'))
  })
})

describe('the line of a document that was changed', () => {
  const done = (made: number, left: number, seen = false): WorkState => ({
    ...{ kind: 'done', path: 'Plan.hwpx', seen },
    changed: { made, left },
  })

  it.each([
    [4, 0, 'Lunch is a buffet', '4 changed places'],
    [3, 1, '1 place you edited yourself was left as you wrote it', '3 changed places'],
    [0, 2, '2 places you edited yourself were left as you wrote it', '2 places not put in'],
  ])('tells %i changed and %i left places, and leads to them', async (made, left, text, count) => {
    const over = workOf([editAt('plan', done(made, left))], { progress: null })
    await show(over, { 'Plan.hwpx': changed(made, left) })
    expect(sub(planRow())).toBe(text)
    expect(planRow().textContent).toContain(count)
    expect(planRow().textContent).not.toContain(tx('isNew'))
    // the document was opened meanwhile: what is to be checked is still told
    await page.update(workOf([]))
    expect(sub(planRow())).toBe(text)
    await page.click(page.button(documents('confirm'), planRow()))
    expect(page.bundle.changes).toHaveBeenCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
  })

  it('says that nothing had to be changed, until the document was opened', async () => {
    const over = (seen: boolean) => workOf([editAt('plan', done(0, 0, seen))], { progress: null })
    await show(over(false), { 'Plan.hwpx': { madeFrom: ['Ideas'] } })
    expect(sub(planRow())).toBe(edit('nothingToChange'))
    await page.update(over(true))
    expect(sub(planRow())).toBe('Made from Ideas')
  })

  it('has no line for a changed file the project does not list', () => {
    const work = workOf([editAt('plan', done(1, 0))])
    expect(madeItems({ made: [], reference: [] }, work)).toEqual([])
  })

  it('is new when it is a changed copy', async () => {
    const copy = { how: 'copy', base: 'old/Plan 2026.hwp' } as const
    const made = { ...madeAt('plan'), ...copy }
    await show(workOf([made]))
    expect(sub(planRow())).toBe('Made from a copy of Plan 2026')
    expect(planRow().textContent).toContain(tx('isNew'))
    await page.update(
      workOf([{ ...documentAt('talk', { kind: 'writing', step: 'building' }), ...copy }]),
    )
    expect(page.row('work:talk').textContent).toContain(edit('editing'))
    expect(sub(page.row('work:talk'))).toBe(tx('stepBuilding'))
  })
})

describe('a document whose sources changed', () => {
  const stale = (...sources: string[]) => workOf([], { stale: [{ path: 'Plan.hwpx', sources }] })

  it('names the source, or counts them, and stays as it is when the person says so', async () => {
    await show(stale('old/Budget 2026.xlsx'))
    expect(sub(planRow())).toBe('Budget 2026.xlsx has changed since')
    page.work.keepAsIs.mockImplementation(async () => {
      page.work.snapshot = workOf([])
      return { status: 'ok' }
    })
    await page.click(page.button(edit('keepAsIs'), planRow()))
    expect(page.work.keepAsIs).toHaveBeenCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
    expect(page.buttons(planRow())).toEqual([''])
    expect(document.activeElement).toBe(planRow())
    await page.update(stale('a.docx', 'b.docx'))
    expect(sub(planRow())).toBe('2 sources have changed since')
  })

  it('opens the plan that brings the changes in, or says why there is none', async () => {
    await show(stale('a.docx'))
    page.work.reflect.mockResolvedValueOnce({ status: 'no-tools' })
    await page.click(page.button(edit('reflect'), planRow()))
    expect(page.one('.project-messages').textContent).toBe(tx('noTools'))
    page.work.reflect.mockImplementation(async () => {
      page.work.snapshot = { ...stale(), plan: { ...PLAN, documents: [toEdit('plan')] } }
      return { status: 'ok' }
    })
    await page.click(page.button(edit('reflect'), planRow()))
    expect(page.work.reflect).toHaveBeenLastCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
    expect(page.title()).toBe(tx('planTitle'))
  })

  it('tells first what the document itself needs, and offers no AI while it is off', async () => {
    page.turnAi(false)
    await show(stale('a.docx'), { 'Plan.hwpx': changed(1, 0) })
    expect(sub(planRow())).toBe('Lunch is a buffet')
    page.bundle.snapshot = files()
    act(() => page.bundle.changed())
    await page.settle()
    expect(page.buttons(planRow())).toEqual([edit('keepAsIs'), ''])
  })
})

describe('the line above', () => {
  const writing: WorkState = { kind: 'writing', step: 'writing' }
  const turn: WorkState = { kind: 'waiting', for: { how: 'turn', name: 'Plan.hwpx' } }

  it('says that documents are changed, written, or both', async () => {
    await show(workOf([editAt('plan', writing), editAt('budget', turn)]))
    expect(page.notice()).toContain(edit('runsTurn'))
    await page.update(workOf([editAt('plan', writing), documentAt('notice', turn)]))
    expect(page.notice()).toContain(edit('runsTurnBoth'))
    await page.update(workOf([editAt('plan', writing)]))
    expect(page.notice()).toContain(edit('runsOne'))
  })

  it('does not count what waits for the person as going on', async () => {
    await show(workOf([editAt('plan', waits('unsaved')), editAt('budget', waits('held'))]))
    expect(page.notice()).toBe('2 documents were handed over to the AI. 2 are waiting.')
    expect(page.button(tx('stopAll'))).toBeTruthy()
  })
})

describe('the lines of the conversation', () => {
  const said = (note: WorkNote, lang: 'en' | 'ko' = 'ko') =>
    lineText(lang, { note, summary: '' } as Parameters<typeof lineText>[1])
  const change = (made: number, left: number): WorkNote => ({
    ...{ note: 'changed', id: 'a', path: 'sub/운영 계획서.hwpx' },
    ...{ made, left },
  })
  const wait = (reason: WaitsForDocument): WorkNote => ({
    ...{ note: 'waits', id: 'a', name: '안내문.docx' },
    for: reason,
  })

  it.each<[WorkNote, string]>([
    [{ note: 'started', count: 3 }, '문서 3개를 쓰기 시작했습니다.'],
    [{ note: 'started', count: 3, changed: 3 }, '문서 3개를 고치기 시작했습니다.'],
    [{ note: 'started', count: 3, changed: 1 }, '문서 3개를 쓰고 고치기 시작했습니다.'],
    [{ note: 'all-made', count: 3 }, '새 문서 3개를 모두 만들었습니다.'],
    [{ note: 'all-made', count: 3, changed: 3 }, '문서 3개를 모두 고쳤습니다.'],
    [{ note: 'all-made', count: 4, changed: 2 }, '문서 4개를 모두 마쳤습니다.'],
    [change(4, 0), '운영 계획서.hwpx에서 4곳을 고쳤습니다.'],
    [change(3, 1), '운영 계획서.hwpx에서 3곳을 고쳤습니다. 직접 고치신 1곳은 넣지 않았습니다.'],
    [change(0, 1), '운영 계획서.hwpx에서 직접 고치신 1곳은 넣지 않았습니다.'],
    [change(0, 0), '운영 계획서.hwpx에는 바꿀 곳이 없었습니다.'],
    [
      wait('unsaved'),
      '안내문.docx는 저장하지 않은 변경이 있어 기다립니다. 저장하면 이어서 합니다.',
    ],
  ])('say %o', (note, text) => {
    expect(said(note)).toBe(text)
  })

  it('tell every reason to wait apart', () => {
    const reasons: WaitsForDocument[] = [
      ...(['unsaved', 'held', 'detached', 'ai-busy', 'recovery', 'same-document'] as const),
    ]
    expect(new Set(reasons.map((reason) => said(wait(reason), 'en'))).size).toBe(6)
  })
})
