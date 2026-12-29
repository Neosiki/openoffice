/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SharedSuggestion } from '@genoffice/project-store/bundle-api'
import { documentRow, PROJECT } from './helpers/fake-project-bundle'
import { later, openPage, textOf, type Page } from './helpers/project-tab-page'

const tx = textOf('suggest')
const documents = textOf('documents')
const shared = textOf('shared')
const shell = textOf('shell')
const projectId = PROJECT.id

let page: Page
beforeEach(() => {
  page = openPage()
})
afterEach(() => page.close())

const suggestion = (key: string, patch: Partial<SharedSuggestion> = {}): SharedSuggestion => ({
  key,
  kind: 'date',
  name: `Name ${key}`,
  value: '2027-03-13',
  documents: 3,
  places: 5,
  examples: [
    { path: 'plan.hwp', before: 'When: ', hit: 'March 13', after: ', 2 PM' },
    { path: 'sub/notice.docx', before: '', hit: '2027-03-13', after: '' },
  ],
  ...patch,
})
const many = (count: number) => Array.from({ length: count }, (_, n) => suggestion(`${n + 1}`))
const total = suggestion('total', {
  kind: 'amount',
  value: 1250,
  currency: 'USD',
  link: { path: 'budget.xlsx', label: 'Total' },
})

async function open(found: SharedSuggestion[]): Promise<void> {
  page.bundle.suggestions.mockResolvedValue(found)
  await page.show({ suggestionCount: found.length })
  await page.click(page.button(shared('showSuggestions')))
}
const row = (key: string) => page.row(`suggestion:${key}`)
const tick = (key: string) => page.one<HTMLInputElement>('.align-tick input', row(key))
const add = () => page.one<HTMLButtonElement>('.is-primary')

describe('the suggestions', () => {
  it('shows five at first with nothing ticked, and the rest when asked', async () => {
    await open(many(7))
    expect(page.title()).toBe('Values the documents repeat: 7')
    expect(page.all('.align-suggestion')).toHaveLength(5)
    expect(page.all('.align-tick input').some((box) => (box as HTMLInputElement).checked)).toBe(
      false,
    )
    expect([add().textContent, add().disabled]).toEqual(['Add 0 values', true])
    expect(row('1').textContent).toContain('Sat, March 13, 2027')
    expect(row('1').textContent).toContain('3 documents, 5 places')
    expect(row('1').textContent).toContain('plan.hwpWhen: March 13, 2 PM')
    expect(row('1').textContent).toContain('notice.docx')
    await page.click(page.button('Show 2 more'))
    expect(page.all('.align-suggestion')).toHaveLength(7)
    expect(document.activeElement).toBe(tick('6'))
  })

  it('adds the ticked ones under their names, with the link, and goes back', async () => {
    await open([...many(2), total])
    await page.click(tick('2'))
    await page.type(page.one('.project-input', row('2')), ' Event day ')
    await page.click(tick('total'))
    const link = page.one<HTMLInputElement>('.align-link input', row('total'))
    expect(link.checked).toBe(true)
    expect(row('total').textContent).toContain('Same as Total in budget.xlsx.')
    expect(row('total').textContent).toContain('$1,250')
    await page.click(add())
    expect(page.bundle.addSuggestions).toHaveBeenCalledExactlyOnceWith({
      projectId,
      items: [
        { key: '2', name: 'Event day', link: false },
        { key: 'total', name: 'Name total', link: true },
      ],
    })
    expect(page.title()).toBeUndefined()
  })

  it('takes no link the person turned down, and the kind for an empty name', async () => {
    await open([total])
    await page.click(tick('total'))
    await page.click(page.one('.align-link input'))
    await page.type(page.one('.project-input', row('total')), '  ')
    await page.click(add())
    expect(page.bundle.addSuggestions.mock.calls[0]![0].items).toEqual([
      { key: 'total', name: 'Amount', link: false },
    ])
  })

  it('stays with the reason when they could not be added, and runs once', async () => {
    await open(many(1))
    await page.click(tick('1'))
    const done = later<{ status: 'full' }>()
    page.bundle.addSuggestions.mockReturnValue(done.promise)
    await page.click(add())
    await page.click(add())
    expect(page.bundle.addSuggestions).toHaveBeenCalledTimes(1)
    await act(async () => done.answer({ status: 'full' }))
    await page.settle()
    expect(page.said()).toBe(shell('failedFull'))
    expect(tick('1').checked).toBe(true)
  })

  it('does not come back from another view when it was closed meanwhile', async () => {
    await open(many(1))
    await page.click(tick('1'))
    const done = later<{ status: 'ok' }>()
    page.bundle.addSuggestions.mockReturnValue(done.promise)
    await page.click(add())
    await page.click(page.one('.project-head .project-button'))
    await act(async () => done.answer({ status: 'ok' }))
    await page.settle()
    expect(page.title()).toBe('Settings')
  })

  it('does not show one again, and gives the focus to the next', async () => {
    await open(many(3))
    await page.click(page.button(tx('dismiss'), row('2')))
    expect(page.bundle.dismissSuggestion).toHaveBeenCalledExactlyOnceWith({ projectId, key: '2' })
    expect(page.all('.align-suggestion')).toHaveLength(2)
    expect(page.said()).toBe(tx('dismissed', { name: 'Name 2' }))
    expect(document.activeElement).toBe(tick('3'))
    await page.click(page.button(tx('dismiss'), row('3')))
    expect(document.activeElement).toBe(tick('1'))
    await page.click(page.button(tx('dismiss'), row('1')))
    expect(page.text()).toContain(tx('none'))
    expect(document.activeElement).toBe(page.one('.project-view-head h2'))
  })

  it('keeps what was typed and ticked when it is read again', async () => {
    await open(many(2))
    await page.click(tick('1'))
    await page.type(page.one('.project-input', row('1')), 'Mine')
    page.bundle.suggestions.mockResolvedValue([suggestion('new'), ...many(2)])
    await page.changed()
    expect(page.all('.align-suggestion')).toHaveLength(3)
    expect(tick('1').checked).toBe(true)
    expect(page.one<HTMLInputElement>('.project-input', row('1')).value).toBe('Mine')
  })

  it('says when there are none, and tries again when it could not read', async () => {
    page.bundle.suggestions.mockRejectedValueOnce(new Error('no'))
    page.bundle.suggestions.mockResolvedValue([])
    await page.show({ suggestionCount: 1 })
    await page.click(page.button(shared('showSuggestions')))
    expect(page.text()).toContain(shell('readFailed'))
    await page.click(page.button(shell('tryAgain')))
    expect(page.text()).toContain(tx('none'))
  })
})

describe('the button beside the documents', () => {
  const picker = () => page.one('.project-head-action')

  it('opens the picking at any time, with the documents made already ticked', async () => {
    await page.show({
      made: ['notice.docx', 'budget.xlsx', 'plan.hwp'].map((path) => documentRow(path)),
    })
    await page.click(picker())
    expect(page.title()).toBe(documents('pickTitle'))
    const boxes = page.all('input') as HTMLInputElement[]
    expect(boxes.map((box) => box.checked)).toEqual([true, true, false])
    await page.click(boxes[1]!)
    await page.click(page.button('Pick 1 document'))
    expect(page.bundle.setRoles).toHaveBeenCalledExactlyOnceWith({
      projectId,
      documents: [{ path: 'budget.xlsx', role: 'reference' }],
    })
  })

  it('goes back to the button when nothing was picked', async () => {
    await page.show()
    await page.click(picker())
    await page.click(page.button(documents('pickCancel')))
    expect(page.bundle.setRoles).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(picker())
  })

  it('is not there while no choice could be kept', async () => {
    await page.show({ unwritable: true })
    expect(page.all('.project-head-action')).toHaveLength(0)
  })
})
