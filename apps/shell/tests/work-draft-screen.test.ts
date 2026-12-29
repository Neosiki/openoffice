/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DraftFile, RulesDraft } from '@genoffice/project-store/work-api'
import { workOf } from './helpers/fake-project-work'
import { WorkPage } from './helpers/work-page'
import { panelText, workText } from '../src/renderer/src/project/work/work-text'

/** Drafting the instructions: what is read, how it goes on, and that nothing is written before [Add] */

const page = WorkPage.use({ hasChat: true })
const tx = (key: Parameters<typeof panelText>[1], params?: Parameters<typeof panelText>[2]) =>
  panelText('en', key, params)

const filesOf = (count: number): DraftFile[] =>
  Array.from({ length: count }, (_, index) => ({
    path: `sub/file${index}.docx`,
    name: `file${index}.docx`,
    ext: 'docx',
    editedAt: '2026-12-20T00:00:00.000Z',
    picked: index < 5,
  }))
const DRAFT: Extract<RulesDraft, { state: 'ready' }> = {
  state: 'ready',
  files: 3,
  rules: [
    {
      text: 'End sentences formally.',
      from: ['a/plan.hwpx', 'b.docx', 'c.docx'],
      hasAddress: false,
    },
    { text: 'Write the weekday after a date.', from: ['b.docx'], hasAddress: false },
    { text: 'Applications go to https://example.org/form.', from: ['c.docx'], hasAddress: true },
  ],
}
const comes = async (drafted: RulesDraft): Promise<void> => {
  page.work.drafted = drafted
  act(() => page.work.changed())
  await page.settle()
}
const openDraft = async (): Promise<void> => {
  await page.show(workOf([]))
  await page.click(page.button(tx('draftOffer'), page.panel()))
}
const view = () => page.one('.work-draft')
const boxes = () =>
  page.all<HTMLInputElement>('input[type="checkbox"]', view()) as HTMLInputElement[]
const ticked = () => boxes().map(({ checked }) => checked)
const make = () => page.button(tx('draftMake'), view())
const add = (count: number) => page.button(tx('rulesAdd', { count }), view())
const said = () => page.one('.project-messages', view()).textContent

beforeEach(() => localStorage.clear())

describe('what a draft is made from', () => {
  it('is five files at first and ten at most', async () => {
    page.work.files = filesOf(12)
    await openDraft()
    expect(page.title()).toBe(tx('draftTitle'))
    expect(document.activeElement?.textContent).toBe(tx('draftTitle'))
    expect(ticked().filter(Boolean)).toHaveLength(5)
    for (const box of boxes().slice(5, 11)) await page.click(box)
    expect(ticked().filter(Boolean)).toHaveLength(10)
    expect(boxes()[10]!.getAttribute('aria-disabled')).toBe('true')
    await page.click(boxes()[0]!)
    await page.click(boxes()[11]!)
    await page.click(make())
    const [{ paths }] = page.work.startDraft.mock.calls[0] as unknown as [{ paths: string[] }]
    expect(paths).toHaveLength(10)
    expect(paths).not.toContain('sub/file0.docx')
    expect(paths).toContain('sub/file11.docx')
  })

  it('needs one of them', async () => {
    page.work.files = filesOf(1)
    await openDraft()
    await page.click(boxes()[0]!)
    expect(make().disabled).toBe(true)
  })

  it('is what the person says when there is no file to read', async () => {
    await openDraft()
    const field = page.one('textarea', view())
    expect(page.one('label', view()).textContent).toBe(tx('draftAbout'))
    expect(make().disabled).toBe(true)
    await page.type(field, '  A workshop every spring ')
    await page.click(make())
    expect(page.work.startDraft).toHaveBeenCalledWith({
      projectId: 'p1',
      about: 'A workshop every spring',
    })
    expect(view().textContent).toContain(tx('draftRunningAbout'))
  })

  it('can be read again when the files were not listed', async () => {
    page.work.draftFiles.mockRejectedValueOnce(new Error('away'))
    page.work.files = filesOf(2)
    await openDraft()
    await page.click(page.button('Try again', view()))
    expect(boxes()).toHaveLength(2)
  })
})

describe('starting it', () => {
  beforeEach(() => {
    page.work.files = filesOf(2)
  })

  it('passes the gate of the AI panel: without a connection the panel asks for one', async () => {
    page.subscription.statuses.mockResolvedValue({
      'claude-code': { provider: 'claude-code', state: 'signed-out', meteredAccepted: false },
      codex: { provider: 'codex', state: 'signed-out', meteredAccepted: false },
    })
    await openDraft()
    await page.click(page.one('.ai-panel-collapse'))
    page.work.startDraft.mockResolvedValueOnce({ status: 'not-connected' })
    await page.click(make())
    expect(page.all('.ai-sub-prompt', page.panel())).toHaveLength(1)
    expect(page.all('[data-own-ai]')).toHaveLength(0)
    expect(boxes()).toHaveLength(2)
  })

  it.each([
    ['gone', 'draftFilesGone'],
    ['no-tools', 'draftNoTools'],
  ] as const)('says why it did not begin: %s', async (status, key) => {
    await openDraft()
    page.work.startDraft.mockResolvedValueOnce({ status })
    await page.click(make())
    expect(said()).toBe(tx(key))
    expect(page.title()).toBe(tx('draftTitle'))
  })

  it('waits while nobody knows the connection yet, and then goes on by itself', async () => {
    await openDraft()
    page.work.startDraft.mockResolvedValueOnce({ status: 'checking' })
    await page.click(make())
    expect(said()).toBe(workText('en', 'checking'))
    await page.settle(1_100)
    expect(page.work.startDraft).toHaveBeenCalledTimes(2)
    expect(view().textContent).toContain('Reading 2 documents')
  })
})

describe('while it runs', () => {
  it('can be stopped, and leaves the focus of somebody who writes in the panel alone', async () => {
    page.work.files = filesOf(2)
    await openDraft()
    await page.click(make())
    expect(document.activeElement?.textContent).toBe(tx('draftTitle'))
    await page.click(page.button('Stop', view()))
    expect(page.work.dropDraft).toHaveBeenCalledTimes(1)
    expect(boxes()).toHaveLength(2)
    await page.click(make())
    const composer = page.one('textarea', page.panel())
    act(() => composer.focus())
    await comes(DRAFT)
    expect(page.title()).toBe(tx('rulesTitle'))
    expect(document.activeElement).toBe(composer)
    // nor later, when the person came to the sentences
    await page.click(boxes()[0]!)
    expect(document.activeElement).toBe(boxes()[0])
  })

  it('tells why it stopped, and tries again with the same files', async () => {
    page.work.files = filesOf(3)
    await openDraft()
    await page.click(boxes()[1]!)
    await page.click(make())
    await comes({
      state: 'stopped',
      stop: { why: 'limit', kind: 'rate-limit', provider: 'claude-code' },
    })
    expect(view().textContent).toContain('Claude')
    await page.click(page.button('Try again', view()))
    const calls = page.work.startDraft.mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual(calls[0])
    await comes({ state: 'stopped', stop: { why: 'failed', reason: 'no-document' } })
    expect(view().textContent).toContain(tx('draftUnread'))
    await page.click(page.button(tx('draftOtherFiles'), view()))
    expect(ticked()).toEqual([true, false, true])
  })
})

describe('the sentences', () => {
  it('are ticked but for those with an address, which say why, and are written on [Add] only', async () => {
    page.work.drafted = DRAFT
    await openDraft()
    expect(page.title()).toBe(tx('rulesTitle'))
    expect(ticked()).toEqual([true, true, false])
    const rows = page.all('.work-rule', view()).map((node) => node.textContent)
    expect(rows[0]).toContain('plan, b and 1 more')
    expect(rows[2]).toContain(tx('ruleLeftOut'))
    expect(rows[0]).not.toContain('address')
    expect(page.work.addRules).not.toHaveBeenCalled()
    await page.click(boxes()[1]!)
    await page.click(add(1))
    expect(page.work.addRules).toHaveBeenCalledWith({
      projectId: 'p1',
      rules: ['End sentences formally.'],
    })
    expect(page.title()).toBe('Settings')
    expect(page.one('.settings-pane').dataset.section).toBe('instructions')
    expect(page.one('.settings-pane [role="status"]').textContent).toBe(
      tx('rulesAdded', { count: 1 }),
    )
  })

  it('are changed in their place, and one without its address any more is ticked', async () => {
    page.work.drafted = DRAFT
    await openDraft()
    const edit = (index: number) => page.click(page.button('Edit', page.row(`rule:${index}`)))
    const field = () => page.one<HTMLTextAreaElement>('textarea', view())
    await edit(2)
    expect(document.activeElement).toBe(field())
    // it is in no sentence before [Change]
    await page.click(add(2))
    expect(said()).toBe(tx('ruleOpen'))
    await page.type(field(), '   ')
    await page.click(page.button('Change', view()))
    expect(page.one('[role="alert"]', view()).textContent).toContain('300')
    await page.type(field(), 'Applications go\nto the office.')
    await page.click(page.button('Change', view()))
    expect(document.activeElement).toBe(page.button('Edit', page.row('rule:2')))
    expect(ticked()).toEqual([true, true, true])
    // Escape leaves the sentence as it was, and the view open
    await edit(0)
    await page.type(field(), 'Nothing')
    await page.key('Escape')
    await page.click(add(3))
    expect(page.work.addRules.mock.calls[0]![0].rules).toEqual([
      'End sentences formally.',
      'Write the weekday after a date.',
      'Applications go to the office.',
    ])
  })

  it('stay with what was ticked and changed when the person leaves and comes back', async () => {
    page.work.drafted = DRAFT
    await openDraft()
    await page.click(boxes()[1]!)
    await page.key('Escape')
    expect(page.title()).toBeUndefined()
    // anything of the project changed meanwhile
    await comes(DRAFT)
    await page.click(page.button(tx('draftOffer'), page.panel()))
    expect(ticked()).toEqual([true, false, false])
    expect(document.activeElement?.textContent).toBe(tx('rulesTitle'))
    expect(page.work.dropDraft).not.toHaveBeenCalled()
    await page.click(page.button(workText('en', 'discard'), view()))
    expect(page.work.dropDraft).toHaveBeenCalledTimes(1)
    expect(page.title()).toBeUndefined()
  })

  it('stay open when they could not be written', async () => {
    page.work.drafted = DRAFT
    await openDraft()
    page.work.addRules.mockResolvedValueOnce({ status: 'unwritable' })
    await page.click(add(2))
    expect(said()).toContain("can't be written")
    expect(ticked()).toEqual([true, true, false])
  })

  it('may be none, which is said', async () => {
    page.work.drafted = { ...DRAFT, rules: [] }
    page.work.files = filesOf(1)
    await openDraft()
    expect(view().textContent).toContain(tx('rulesNone'))
    await page.click(page.button(tx('draftOtherFiles'), view()))
    expect(boxes()).toHaveLength(1)
  })
})

describe('the way there', () => {
  it('is in the instructions of the settings too, while they are empty', async () => {
    await page.show(workOf([]))
    await page.click(page.button('Settings'))
    await page.click(page.button('Instructions'))
    const main = () => page.one('.project-main')
    const offers = () => page.buttons(main()).filter((label) => label === tx('draftOffer'))
    expect(offers()).toHaveLength(1)
    await page.type(page.one('.settings-text', main()), 'Write formally.')
    expect(offers()).toHaveLength(0)
    await page.type(page.one('.settings-text', main()), '')
    await page.click(page.button(tx('draftOffer')))
    expect(page.title()).toBe(tx('draftTitle'))
  })

  it('ends with AI', async () => {
    let turned!: (choice: object) => void
    ;(window as unknown as Record<string, unknown>).aiOfficeEditorChoice = {
      get: async () => ({ off: [], aiFeatures: true, locked: false }),
      onChange: (listener: typeof turned) => {
        turned = listener
        return () => undefined
      },
    }
    await openDraft()
    act(() => turned({ off: [], aiFeatures: false, locked: false }))
    await page.settle()
    expect(page.title()).toBeUndefined()
    expect(page.all('.work-draft')).toHaveLength(0)
  })
})
