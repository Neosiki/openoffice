/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import type { WorkSnapshot, WorkStart } from '@genoffice/project-store/work-api'
import { snapshotOf } from './helpers/fake-project-bundle'
import { documentAt, madeAt, PLAN, PLANNED, workOf } from './helpers/fake-project-work'
import { WorkPage } from './helpers/work-page'
import { workText } from '../src/renderer/src/project/work/work-text'

/** The documents handed to the AI on the project's tab: the plan, the lines, the questions */

const page = WorkPage.use()
const tx = (key: Parameters<typeof workText>[1], params?: Parameters<typeof workText>[2]) =>
  workText('en', key, params)

const withPlan = (patch: Partial<typeof PLAN> = {}, rest: Partial<WorkSnapshot> = {}) =>
  workOf([], { plan: { ...PLAN, ...patch }, ...rest })
const planTitle = tx('planTitle')

const states = () =>
  page.all('.work-planned .project-row-state > span').map((node) => node.textContent)

describe('the plan', () => {
  const open = async (snapshot = withPlan()): Promise<void> => {
    await page.show(snapshot)
    await page.click(page.button(tx('viewPlan')))
    expect(page.title()).toBe(planTitle)
  }

  it('waits behind its line when the tab opens, and opens from there', async () => {
    await page.show(withPlan())
    expect(page.title()).toBeUndefined()
    expect(page.notice()).toBe('There is a plan that has not been started: 4 documents.')
    await page.click(page.button(tx('viewPlan')))
    expect(page.title()).toBe(planTitle)
    expect(document.activeElement?.textContent).toBe(planTitle)
    await page.key('Escape')
    expect(page.title()).toBeUndefined()
    expect(document.activeElement).toBe(page.button(tx('viewPlan')))
  })

  it('opens by itself over the documents, and leaves the focus in the AI panel', async () => {
    await page.show(workOf([]))
    const composer = page.one('.project-ai textarea')
    act(() => composer.focus())
    await page.update(withPlan())
    expect(page.title()).toBe(planTitle)
    expect(document.activeElement).toBe(composer)
    // a newer one takes its place there
    await page.update(withPlan({ id: 'plan-2', documents: PLANNED.slice(0, 1) }))
    expect(page.all('.work-planned')).toHaveLength(1)
    expect(document.activeElement).toBe(composer)
  })

  it('does not open over another view, a hidden tab or a field that is typed in', async () => {
    await page.show(workOf([]))
    await page.click(page.button('Settings'))
    await page.update(withPlan())
    expect(page.title()).toBe('Settings')
    await page.key('Escape')
    expect(page.notice()).toContain('plan')

    page.visibility = 'hidden'
    await page.update(withPlan({ id: 'plan-2' }))
    expect(page.title()).toBeUndefined()
    page.visibility = 'visible'

    await page.click(page.button('Edit'))
    expect(document.activeElement?.tagName).toBe('INPUT')
    await page.update(withPlan({ id: 'plan-3' }))
    expect(page.title()).toBeUndefined()
  })

  it('shows what stays, what is added and what changes, and what no AI is told', async () => {
    await open(
      withPlan({
        values: [
          ...PLAN.values,
          { ...PLAN.values[0]!, id: 'v-fee', name: 'Fee', keptFromAi: true },
        ],
      }),
    )
    const values = ['day', 'start', 'place', 'fee'].map(
      (name) => page.row(`value:v-${name}`).textContent,
    )
    expect(values[0]).toBe('DateSat, March 13, 2027Edit')
    expect(values[1]).toContain('To add: 2:00 PM')
    expect(values[2]).toMatch(/Room 1.*→.*City hall, room 2/)
    expect(values[3]).toContain(tx('valueKept'))
    expect(values.slice(0, 3).join()).not.toContain(tx('valueKept'))
  })

  it('has no shared content without a value', async () => {
    await open(withPlan({ values: [] }))
    expect(page.all('#work-values')).toHaveLength(0)
  })

  it('tells when each document starts as the person picks', async () => {
    await open()
    expect(states()).toEqual([
      'Starts right away',
      'Number 2 in line',
      'Number 3 in line',
      'Number 4 in line',
    ])
    await page.click(page.all('input[type="radio"]')[1]!)
    expect(states()).toEqual([
      'Starts right away',
      'Starts right away',
      'After Plan',
      'After Plan and Budget',
    ])
  })

  it('writes one at a time where the connection wants it, and says so', async () => {
    const settings = { ...workOf([]).settings, mode: 'together' as const }
    await open(withPlan({ oneAtATime: true }, { settings }))
    expect(states()[1]).toBe('Number 2 in line')
    expect(page.one('.work-ways').textContent).toContain(tx('oneAtATime'))
    expect(page.all('input[type="checkbox"]')).toHaveLength(1)
    await page.update(withPlan({ alwaysAsks: true }, { settings }))
    expect(page.all('input[type="checkbox"]')).toHaveLength(0)
    const [turn, together] = page.all('input[type="radio"]') as HTMLInputElement[]
    expect([turn!.checked, together!.disabled]).toEqual([true, true])
    // what was picked for other connections is not lost
    await page.click(page.button(tx('start')))
    expect(page.work.start).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'together', ask: true }),
    )
  })

  it('takes a document off with the focus on the next one, and puts all back', async () => {
    await open()
    page.work.editPlan.mockImplementation(async ({ edit }) => {
      const left = 'remove' in edit ? PLANNED.slice(3) : []
      const documents = PLANNED.filter((each) => !left.includes(each))
      page.work.snapshot = withPlan({ documents, left })
      return { plan: page.work.snapshot.plan }
    })
    await page.click(page.button(tx('takeOff'), page.row('plan:talk')))
    expect(page.work.editPlan).toHaveBeenLastCalledWith({
      projectId: 'p1',
      planId: 'plan-1',
      edit: { remove: 'talk' },
    })
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Take off: Notice.docx')
    expect(page.one('#work-documents').textContent).toBe('3 new documents')
    expect(page.row('plan:left').textContent).toContain('1 document was taken off.')
    await page.click(page.button(tx('putBack')))
    expect(page.work.editPlan).toHaveBeenLastCalledWith(
      expect.objectContaining({ edit: { restore: true } }),
    )
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Take off: Talk.pptx')
  })

  it('has nothing to start without a document', async () => {
    await open(withPlan({ documents: [], left: PLANNED }))
    expect(page.button(tx('start')).disabled).toBe(true)
    expect(page.one('.project-main').textContent).toContain(tx('noDocuments'))
  })

  it('changes a value in its own field, and stays there when main cannot read it', async () => {
    await open()
    await page.click(page.button('Edit', page.row('value:v-start')))
    const field = document.activeElement as HTMLInputElement
    expect([field.type, field.value]).toEqual(['time', '14:00'])
    page.work.editPlan.mockResolvedValueOnce({ plan: PLAN, invalid: true })
    await page.type(field, '15:30')
    await page.click(page.button('Change'))
    expect(page.work.editPlan).toHaveBeenLastCalledWith(
      expect.objectContaining({ edit: { value: 'v-start', raw: '15:30' } }),
    )
    expect(page.one('[role="alert"]').textContent).toBe('Pick a time.')
    await page.click(page.button('Change'))
    expect(page.all('form', page.one('.project-main'))).toHaveLength(0)
    expect(document.activeElement).toBe(page.button('Edit', page.row('value:v-start')))
  })

  it('keeps what is typed with its value when others go, and lets go of it with the value', async () => {
    await open()
    await page.click(page.button('Edit', page.row('value:v-start')))
    await page.type(document.activeElement as HTMLInputElement, '15:30')
    await page.update(withPlan({ values: PLAN.values.slice(1) }))
    const field = document.activeElement as HTMLInputElement
    expect(field.value).toBe('15:30')
    expect(page.row('value:v-start').contains(field)).toBe(true)

    // its own item is taken off the shared content somewhere else
    await page.update(withPlan({ values: PLAN.values.slice(2) }))
    expect(page.all('.project-main form')).toHaveLength(0)
    expect(page.one('.project-messages .project-notice').textContent).toBe(
      "Couldn't do that: it is not there any more.",
    )
    expect(document.activeElement).toBe(page.button('Edit', page.row('value:v-place')))
    expect(page.work.editPlan).not.toHaveBeenCalled()
    // nothing is in the way of the start any more
    await page.click(page.button(tx('start')))
    expect(page.work.start).toHaveBeenCalled()
  })

  it('leaves the value editor alone by Escape', async () => {
    await open()
    await page.click(page.button('Edit', page.row('value:v-day')))
    await page.key('Escape')
    expect(page.title()).toBe(planTitle)
    expect(page.all('.project-main form')).toHaveLength(0)
    expect(page.work.editPlan).not.toHaveBeenCalled()
  })

  it('starts with what was picked, and goes to the first of its documents', async () => {
    await open()
    await page.click(page.all('input[type="radio"]')[1]!)
    await page.click(page.one('input[type="checkbox"]'))
    page.work.start.mockImplementation(async () => {
      page.work.snapshot = workOf([
        documentAt('plan', { kind: 'writing', step: 'thinking' }),
        documentAt('budget', { kind: 'waiting' }),
      ])
      page.work.changed()
      return { status: 'ok' }
    })
    await page.click(page.button(tx('start')))
    expect(page.work.start).toHaveBeenCalledTimes(1)
    expect(page.work.start).toHaveBeenCalledWith({
      projectId: 'p1',
      planId: 'plan-1',
      mode: 'together',
      ask: false,
    })
    expect(page.title()).toBeUndefined()
    expect(document.activeElement).toBe(page.row('work:plan'))
  })

  it('does not start over a value that is being typed', async () => {
    await open()
    await page.click(page.button('Edit', page.row('value:v-start')))
    await page.click(page.button(tx('start')))
    expect(page.work.start).not.toHaveBeenCalled()
    expect(page.one('.project-messages').textContent).toBe(tx('valueOpen'))
  })

  it('stays pressed while the connection is checked, then goes on by itself', async () => {
    await open()
    page.work.start.mockResolvedValue({ status: 'checking' })
    await page.click(page.button(tx('start')))
    const button = page.button(tx('start'))
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(document.activeElement).toBe(button)
    expect(page.one('.project-messages').textContent).toBe(tx('checking'))
    // a second press is not a second start, and nothing changes meanwhile
    await page.click(button)
    await page.click(page.button(tx('takeOff'), page.row('plan:talk')))
    expect(page.work.start).toHaveBeenCalledTimes(1)
    expect(page.work.editPlan).not.toHaveBeenCalled()
    page.work.start.mockResolvedValue({ status: 'ok' })
    await page.settle(1_000)
    expect(page.work.start).toHaveBeenCalledTimes(2)
    expect(button.getAttribute('aria-busy')).toBe('false')
  })

  it('takes 20 seconds of not knowing for not connected', async () => {
    await open()
    page.work.start.mockResolvedValue({ status: 'checking' })
    await page.click(page.button(tx('start')))
    await page.settle(19_000)
    expect(page.button(tx('start')).getAttribute('aria-busy')).toBe('true')
    await page.settle(2_000)
    expect(page.button(tx('start')).getAttribute('aria-busy')).toBe('false')
    expect(page.one('.project-messages').textContent).toBe(tx('notConnected'))
    const calls = page.work.start.mock.calls.length
    await page.settle(5_000)
    expect(page.work.start).toHaveBeenCalledTimes(calls)
  })

  it('does not start once the person left it', async () => {
    await open()
    page.work.start.mockResolvedValue({ status: 'checking' })
    await page.click(page.button(tx('start')))
    await page.key('Escape')
    await page.settle(3_000)
    expect(page.work.start).toHaveBeenCalledTimes(1)
  })

  it.each<[WorkStart, string]>([
    [{ status: 'no-tools' }, tx('noTools')],
    [{ status: 'gone' }, tx('planGone')],
    [{ status: 'unwritable' }, "Couldn't save: this folder can't be written to."],
  ])('says why nothing started: %o', async (outcome, text) => {
    await open()
    page.work.start.mockResolvedValue(outcome)
    await page.click(page.button(tx('start')))
    expect(page.one('.project-messages .project-notice').textContent).toBe(text)
    expect(page.title()).toBe(planTitle)
  })

  it('opens the value main could not read', async () => {
    await open()
    page.work.start.mockResolvedValue({ status: 'invalid', value: 'v-start' })
    await page.click(page.button(tx('start')))
    const field = page.one<HTMLInputElement>('[data-field="value"]', page.row('value:v-start'))
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field)
  })

  it('closes when the plan is gone, without taking the focus from the AI panel', async () => {
    await open()
    const composer = page.one('.project-ai textarea')
    act(() => composer.focus())
    await page.update(workOf([]))
    expect(page.title()).toBeUndefined()
    expect(document.activeElement).toBe(composer)
  })

  it('is thrown away from its line', async () => {
    await page.show(withPlan())
    await page.click(page.button(tx('discard')))
    expect(page.work.discardPlan).toHaveBeenCalledWith({ projectId: 'p1' })
  })

  it('has one filled button', async () => {
    await open()
    await page.click(page.button('Edit', page.row('value:v-start')))
    expect(page.all('.project-main .is-primary')).toHaveLength(1)
  })
})

describe('a project whose documents were not picked yet', () => {
  it('begins with the first screen once the AI is asked for something', async () => {
    page.bundle.snapshot = snapshotOf({ firstTime: true, made: [] })
    await page.show(workOf([]))
    expect(page.title()).toBe('Pick the documents to keep in line')
    await page.update(workOf([documentAt('plan', { kind: 'waiting' })]))
    expect(page.title()).toBeUndefined()
    expect(page.rows()).toEqual(['work:plan'])
  })

  it('stays there while what was given up can be taken back', async () => {
    page.bundle.snapshot = snapshotOf({ firstTime: true, made: [] })
    await page.show(workOf([], { dropped: 2 }))
    expect(page.title()).toBeUndefined()
    expect(page.button(tx('undo'))).toBeTruthy()
  })

  it('does not show the picking before it knows', async () => {
    page.bundle.snapshot = snapshotOf({ firstTime: true, made: [] })
    let answer: (snapshot: WorkSnapshot) => void = () => undefined
    page.work.open.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await page.show()
    expect(page.title()).toBeUndefined()
    await act(async () => answer(workOf([madeAt('plan')])))
    expect(page.rows()).toEqual(['document:Plan.hwpx'])
  })

  it('picks as before when main has no answer', async () => {
    page.bundle.snapshot = snapshotOf({ firstTime: true, made: [] })
    page.work.open.mockRejectedValue(new Error('no'))
    await page.show()
    expect(page.title()).toBe('Pick the documents to keep in line')
  })
})

describe('what the AI asks', () => {
  const view = {
    surfaceId: 's',
    description: 'For the sign-up part',
    inputs: [
      {
        kind: 'ChoicePicker',
        id: 'how',
        label: 'How do people sign up?',
        required: true,
        variant: 'mutuallyExclusive',
        options: [
          { label: 'By phone', value: 'phone' },
          { label: 'By mail', value: 'mail' },
        ],
        initial: [],
      },
      {
        kind: 'TextField',
        id: 'until',
        label: 'Until when?',
        required: true,
        variant: 'shortText',
        initial: '',
      },
    ],
  }
  const asking = workOf([
    documentAt('plan', { kind: 'writing', step: 'writing' }),
    documentAt('notice', { kind: 'asking', count: 2 }),
  ])

  it('opens from the line of the document, and goes back there with the answer', async () => {
    page.work.question.mockResolvedValue({ name: 'Notice.docx', view })
    await page.show(asking)
    await page.click(page.button(tx('answer')))
    expect(page.title()).toBe('Notice.docx')
    const main = page.one('.project-main')
    expect(main.textContent).toContain('For the sign-up part')
    expect(main.textContent).toContain(tx('questionBlank'))
    expect(page.all('[data-decide-for-me]')).toHaveLength(0)
    expect(page.all('.is-primary, .ai-qcard-btn-primary', main)).toHaveLength(1)
    await page.click(page.button('By mail'))
    page.work.answer.mockImplementation(async () => {
      page.work.snapshot = workOf([
        documentAt('plan', { kind: 'writing', step: 'writing' }),
        documentAt('notice', { kind: 'waiting' }),
      ])
      return { status: 'ok' }
    })
    await page.click(page.button(tx('questionSend')))
    expect(page.work.answer).toHaveBeenCalledWith({
      projectId: 'p1',
      id: 'notice',
      answer: { kind: 'submit', answers: { how: ['mail'], until: '' }, decideForMe: [] },
    })
    expect(page.title()).toBeUndefined()
    expect(document.activeElement).toBe(page.row('work:notice'))
  })

  it('keeps what was typed when nothing could go on', async () => {
    page.work.question.mockResolvedValue({ name: 'Notice.docx', view })
    page.work.answer.mockResolvedValue({ status: 'no-tools' })
    await page.show(asking)
    await page.click(page.button(tx('answer')))
    await page.type(page.one('.ai-qcard-input'), 'March 5')
    await page.click(page.button(tx('questionSend')))
    expect(page.one('.project-messages .project-notice').textContent).toBe(tx('noTools'))
    await page.update(workOf([documentAt('notice', { kind: 'asking', count: 2 })]))
    expect(page.one<HTMLInputElement>('.ai-qcard-input').value).toBe('March 5')
  })

  it('says when there is nothing to answer any more', async () => {
    await page.show(asking)
    await page.click(page.button(tx('answer')))
    expect(page.one('.project-main').textContent).toContain(tx('questionGone'))
  })
})

describe('asked for from outside', () => {
  it('opens the questions, the plan that came just now, and the documents', async () => {
    page.work.question.mockResolvedValue({
      name: 'Notice.docx',
      view: { surfaceId: 's', inputs: [] },
    })
    await page.show(workOf([documentAt('notice', { kind: 'asking', count: 1 })]))
    act(() => page.work.show('question', 'notice'))
    await page.settle()
    expect(page.title()).toBe('Notice.docx')
    page.work.snapshot = withPlan()
    act(() => page.work.show('plan'))
    await page.settle()
    expect(page.title()).toBe(planTitle)
    act(() => page.work.show('documents'))
    await page.settle()
    expect(page.title()).toBeUndefined()
  })
})

describe('while AI is off', () => {
  it('has no plan and no questions open, not even when asked for', async () => {
    page.turnAi(false)
    await page.show(withPlan())
    expect(page.notice()).toBe('')
    act(() => page.work.show('plan'))
    await page.settle()
    expect(page.title()).toBeUndefined()
    act(() => page.work.show('question', 'notice'))
    await page.settle()
    expect(page.title()).toBeUndefined()
  })

  it('keeps the lines without their buttons', async () => {
    page.turnAi(false)
    await page.show(
      workOf([
        madeAt('plan'),
        documentAt('budget', { kind: 'stopped', stop: { why: 'ai-off' }, started: true }),
        documentAt('notice', { kind: 'asking', count: 1 }),
      ]),
    )
    for (const id of ['budget', 'notice']) {
      expect(page.row(`work:${id}`).textContent).toContain(tx('aiIsOff'))
      expect(page.buttons(page.row(`work:${id}`))).toEqual([])
    }
    expect(page.buttons(page.one('.work-notices'))).toEqual([])
    // opening a file needs no AI
    expect(page.buttons(page.row('document:Plan.hwpx'))).toEqual(['Open'])
    expect(page.all('[role="row"]').length).toBeGreaterThan(3)
  })

  it('lets changes that are made go in or be taken off, and nothing else begin', async () => {
    page.turnAi(false)
    const stop = { why: 'app-closed' } as const
    await page.show(
      workOf([
        documentAt('budget', { kind: 'stopped', stop, started: true, ready: true }),
        documentAt('notice', { kind: 'stopped', stop, started: true }),
        {
          ...documentAt('budget', { kind: 'waiting', for: { how: 'held', ready: true } }),
          id: 'talk',
        },
        {
          ...documentAt('budget', { kind: 'waiting', for: { how: 'held', ready: false } }),
          id: 'poster',
        },
      ]),
    )
    expect(page.buttons(page.row('work:talk'))).toEqual([tx('takeOff')])
    expect(page.buttons(page.row('work:poster'))).toEqual([])
    const ready = page.row('work:budget')
    expect(ready.textContent).not.toContain(tx('aiIsOff'))
    expect(page.buttons(ready)).toEqual([tx('resume'), ''])
    expect(page.buttons(page.row('work:notice'))).toEqual([])
    // those speak for all that stopped
    expect(page.buttons(page.one('.work-notices'))).toEqual([])
    await page.click(page.button(tx('resume'), ready))
    expect(page.work.resume).toHaveBeenCalledWith({ projectId: 'p1', id: 'budget' })
    await page.click(page.one('[aria-haspopup="menu"]', ready))
    await page.click(page.all('[role="menuitem"]')[0]!)
    expect(page.work.remove).toHaveBeenCalledWith({ projectId: 'p1', id: 'budget' })
  })
})
