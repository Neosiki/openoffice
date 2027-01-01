/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import type { PlannedDocument, WorkPlan, WorkSnapshot } from '@genoffice/project-store/work-api'
import { PLAN, PLANNED, toEdit, workOf } from './helpers/fake-project-work'
import { WorkPage } from './helpers/work-page'
import { projectTabText } from '../src/renderer/src/i18n/project-tab'
import { editText, workText } from '../src/renderer/src/project/work/work-text'

/** The plan of documents that exist: what is changed, copied and left out */

const page = WorkPage.use()
const tx = (key: Parameters<typeof workText>[1], params?: Parameters<typeof workText>[2]) =>
  workText('en', key, params)
const edit = (key: Parameters<typeof editText>[1], params?: Parameters<typeof editText>[2]) =>
  editText('en', key, params)

const EDITS = [toEdit('plan'), toEdit('budget')]
const COPY: PlannedDocument = {
  ...{ id: 'report', how: 'copy', base: 'old/Report 2026.hwp', summary: 'This year' },
  ...{ name: 'Report.hwp', format: 'hwp', from: [], after: [] },
}
const REFERENCE = { id: 'old', path: 'old/Plan 2026.hwp', how: 'edit', why: 'reference' } as const

const withPlan = (patch: Partial<WorkPlan>, rest: Partial<WorkSnapshot> = {}) =>
  workOf([], { plan: { ...PLAN, values: [], ...patch }, ...rest })
const open = async (patch: Partial<WorkPlan>): Promise<void> => {
  await page.show(withPlan(patch))
  await page.click(page.button(tx('viewPlan')))
}
const headings = () => page.all('.work-plan h2').map((node) => node.textContent)
const main = () => page.one('.project-main').textContent
const message = () => page.one('.project-messages').textContent

describe('a plan with documents that exist', () => {
  it('has them apart from the new ones, says what changes and that a copy is kept', async () => {
    await open({ documents: [PLANNED[2]!, ...EDITS] })
    expect(headings()).toEqual([tx('planTitle'), '2 documents to change', '1 new document'])
    expect(main()).toContain(edit('toEditLead'))
    expect(main()).not.toContain(tx('documentsLead'))
    expect(page.row('plan:plan').textContent).toContain('About plan')
    expect(page.one('.work-ways legend').textContent).toBe(edit('orderBoth'))
    expect(main()).toContain(edit('askAlways'))
  })

  it('takes one off, with the focus on the next one that is seen, and puts it back', async () => {
    await open({ documents: [EDITS[0]!, PLANNED[2]!, EDITS[1]!] })
    page.work.editPlan.mockImplementation(async ({ edit: change }) => {
      page.work.snapshot =
        'remove' in change
          ? withPlan({ documents: [PLANNED[2]!, EDITS[1]!], left: [EDITS[0]!] })
          : withPlan({ documents: [EDITS[0]!, PLANNED[2]!, EDITS[1]!] })
      return { plan: page.work.snapshot.plan }
    })
    await page.click(page.button(tx('takeOff'), page.row('plan:plan')))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Take off: Budget.xlsx')
    await page.click(page.button(tx('putBack')))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Take off: Plan.hwpx')
  })

  it('asks for no order for a single document', async () => {
    await open({ documents: [EDITS[0]!] })
    expect(page.all('.work-ways')).toHaveLength(0)
    await page.click(page.button(tx('start')))
    expect(page.work.start).toHaveBeenCalledWith(expect.objectContaining({ mode: 'turn' }))
  })

  it('stays, and says why, when a document cannot be changed any more', async () => {
    await open({ documents: EDITS })
    page.work.start.mockImplementation(async () => {
      page.work.snapshot = withPlan({
        documents: [EDITS[1]!],
        cannot: [{ id: 'plan', path: 'Plan.hwpx', how: 'edit', why: 'tracked' }],
      })
      return { status: 'changed' }
    })
    await page.click(page.button(tx('start')))
    expect(page.title()).toBe(tx('planTitle'))
    expect(message()).toBe(edit('planChanged'))
    expect(page.row('plan:plan').textContent).toContain(tx('cannotTracked'))
    expect(headings()).toContain('1 document to change')
  })
})

describe('a document that is copied', () => {
  it('tells what it is a copy of, and can be written anew instead and back', async () => {
    await open({ documents: [COPY] })
    const pick = () => page.one<HTMLSelectElement>('select', page.row('plan:report'))
    expect(page.row('plan:report').textContent).toContain(
      edit('copiedFrom', { name: 'Report 2026.hwp' }),
    )
    expect(main()).toContain(edit('copyLead'))
    expect([pick().value, pick().getAttribute('aria-label')]).toEqual([
      'copy',
      'How it is made: Report.hwp',
    ])
    page.work.editPlan.mockImplementation(async () => {
      const documents = [{ ...COPY, how: 'new' as const, from: [COPY.base!] }]
      page.work.snapshot = withPlan({ documents })
      return { plan: page.work.snapshot.plan }
    })
    pick().focus()
    pick().value = 'new'
    pick().dispatchEvent(new Event('change', { bubbles: true }))
    await page.settle()
    expect(page.work.editPlan).toHaveBeenCalledWith({
      ...{ projectId: 'p1', planId: 'plan-1' },
      edit: { way: { id: 'report', how: 'new' } },
    })
    expect(pick().value).toBe('new')
    expect(document.activeElement).toBe(pick())
    expect(page.row('plan:report').textContent).toContain('Written anew from Report 2026')
    expect(main()).not.toContain(edit('copyLead'))
  })
})

describe('documents that are left out', () => {
  const openLabel = projectTabText('en', 'documents', 'openDocument')

  it('have a reason each, and the one thing the person can do', async () => {
    await open({
      documents: EDITS,
      cannot: [
        REFERENCE,
        { id: 'a', path: 'a.docx', how: 'edit', why: 'tracked' },
        { id: 'b', path: 'b.docx', how: 'copy', why: 'hides' },
        { id: 'c', path: 'c.xlsx', how: 'edit', why: 'password' },
        { id: 'd', path: 'd.xlsx', how: 'edit', why: 'cloud-only' },
      ],
    })
    expect(headings()).toContain('5 documents not changed')
    const buttons = ['old', 'a', 'b', 'c', 'd'].map((id) => page.buttons(page.row(`plan:${id}`)))
    expect(buttons).toEqual([[edit('moveUp')], [openLabel], [openLabel], [], [openLabel]])
    expect(page.row('plan:c').textContent).toContain(tx('cannotPassword'))
    expect(page.row('plan:b').textContent).toContain(edit('cannotCopy', { why: tx('cannotHides') }))
    await page.click(page.button(openLabel, page.row('plan:a')))
    expect(page.bundle.openDocument).toHaveBeenCalledWith({ projectId: 'p1', path: 'a.docx' })
  })

  it('go up when the person makes a reference document one of their own', async () => {
    await open({ documents: [], cannot: [REFERENCE] })
    expect(page.button(tx('start')).disabled).toBe(true)
    page.work.editPlan.mockImplementation(async () => {
      const { id, path } = REFERENCE
      page.work.snapshot = withPlan({
        documents: [toEdit('plan', { id, base: path, name: 'Plan 2026.hwp' })],
      })
      return { plan: page.work.snapshot.plan }
    })
    await page.click(page.button(edit('moveUp')))
    expect(page.work.editPlan).toHaveBeenCalledWith(
      expect.objectContaining({ edit: { move: 'old/Plan 2026.hwp' } }),
    )
    expect(headings()).toEqual([tx('planTitle'), '1 document to change'])
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Take off: Plan 2026.hwp')
    expect(page.button(tx('start')).disabled).toBe(false)
  })

  it('stay with another reason, which is said, or with the word that it failed', async () => {
    await open({ documents: EDITS, cannot: [REFERENCE] })
    page.work.editPlan.mockResolvedValueOnce({ plan: page.work.snapshot!.plan, failed: true })
    await page.click(page.button(edit('moveUp')))
    expect(message()).toBe(edit('notMoved'))
    page.work.editPlan.mockImplementation(async () => {
      page.work.snapshot = withPlan({
        documents: EDITS,
        cannot: [{ ...REFERENCE, why: 'signed' }],
      })
      return { plan: page.work.snapshot.plan }
    })
    await page.click(page.button(edit('moveUp')))
    expect(message()).toBe(tx('cannotSigned'))
    expect(page.buttons(page.row('plan:old'))).toEqual([])
  })

  it('are told on the line above the documents when nothing else is in the plan', async () => {
    await page.show(withPlan({ documents: [], cannot: [REFERENCE] }))
    expect(page.notice()).toBe(edit('planEmpty'))
  })
})
