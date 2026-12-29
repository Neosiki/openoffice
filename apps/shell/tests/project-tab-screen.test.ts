/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectFolderApi } from '@genoffice/project-store'
import type {
  BundleSnapshot,
  DocumentRefusal,
  ProjectBundleApi,
  SharedLinkView,
} from '@genoffice/project-store/bundle-api'
import type { Lang } from '@genoffice/i18n'
import { LocaleProvider } from '../src/renderer/src/locale'
import { ProjectApp } from '../src/renderer/src/project/ProjectApp'
import { REFUSALS } from '../src/renderer/src/project/refusal'
import { projectTabText } from '../src/renderer/src/i18n/project-tab'
import {
  documentRow,
  fakeBundleBridge,
  fakeFolderBridge,
  PROJECT,
  sharedRow,
  snapshotOf,
  type FakeBundleBridge,
} from './helpers/fake-project-bundle'
import { fakeAiOffice } from './helpers/fake-project-ai'

/** The first screen of a project's tab against fake bridges: every state, and all of it by keyboard */

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let bundle: FakeBundleBridge
let folder: ReturnType<typeof fakeFolderBridge>
const revealPath = vi.fn(async () => undefined)
const preview = vi.fn((_path: string) => new Promise<never>(() => undefined))
const openWithPaths = vi.fn(async () => undefined)

const shared = projectTabText.bind(null, 'en', 'shared') as (
  key: Parameters<typeof projectTabText<'shared'>>[2],
  params?: Record<string, string | number>,
) => string
const documents = projectTabText.bind(null, 'en', 'documents') as (
  key: Parameters<typeof projectTabText<'documents'>>[2],
  params?: Record<string, string | number>,
) => string
const shell = (key: Parameters<typeof projectTabText<'shell'>>[2]) =>
  projectTabText('en', 'shell', key)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  bundle = fakeBundleBridge()
  folder = fakeFolderBridge()
  for (const mock of [revealPath, preview, openWithPaths]) mock.mockClear()
  const page = window as unknown as Record<string, unknown>
  window.projectBundleApi = bundle as unknown as ProjectBundleApi
  window.projectFolderApi = folder as unknown as ProjectFolderApi
  page.aiOffice = { ...fakeAiOffice(), revealPath }
  page.aiOfficeQuickLookHome = { preview }
  page.aiOfficeGenerate = { openWithPaths }
  // jsdom has no element scrolling; the AI panel keeps its thread at the end
  Element.prototype.scrollTo = () => undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  const page = window as unknown as Record<string, unknown>
  for (const name of [
    'projectBundleApi',
    'projectFolderApi',
    'aiOffice',
    'aiOfficeQuickLookHome',
    'aiOfficeGenerate',
    'aiOfficeEditorChoice',
  ]) {
    delete page[name]
  }
  document.documentElement.dir = ''
  vi.useRealTimers()
})

/** lets answers and the coalesced reading come in */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(100)))

async function show(patch?: Partial<BundleSnapshot>, lang: Lang = 'en'): Promise<void> {
  if (patch) bundle.snapshot = snapshotOf(patch)
  await act(async () => {
    const app = createElement(ProjectApp, { projectId: PROJECT.id })
    root.render(createElement(LocaleProvider, { initial: lang, children: app }))
  })
  await settle()
}

/** main tells of a change, and answers with this one */
async function update(patch: Partial<BundleSnapshot>): Promise<void> {
  bundle.snapshot = snapshotOf(patch)
  act(() => bundle.changed())
  await settle()
}

const visible = (node: Element) => !node.closest('[hidden]')
const all = (selector: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>(selector)].filter(visible)
const one = <T extends HTMLElement = HTMLElement>(selector: string, within?: ParentNode): T => {
  const found = all(selector, within)
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`)
  return found[0] as T
}
const text = () =>
  all('.project-main > *, .project-column > *')
    .map((node) => node.textContent)
    .join('\n')
const row = (key: string) => one(`[data-row="${key}"]`)
const doc = (path: string) => row(`document:${path}`)
const button = (label: string, within?: ParentNode) => {
  const found = all('button', within).filter((node) => node.textContent?.trim() === label)
  if (found.length !== 1) throw new Error(`${found.length} buttons "${label}"`)
  return found[0] as HTMLButtonElement
}
const hasButton = (label: string, within?: ParentNode) =>
  all('button', within).some((node) => node.textContent?.trim() === label)
const title = () => all('.project-view-head h2')[0]?.textContent

async function click(node: HTMLElement): Promise<void> {
  await act(async () => {
    node.focus()
    node.click()
  })
  await settle()
}
async function key(name: string, node: Element = document.activeElement!): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  await act(async () => void node.dispatchEvent(event))
  await settle()
  return event
}
async function type(node: HTMLElement, value: string): Promise<void> {
  const proto = node instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(node, value)
    node.dispatchEvent(
      new Event(node instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })
}

describe('reading', () => {
  it('shows the project, its shared content and both lists of documents', async () => {
    await show()
    expect(one('h1').textContent).toBe(PROJECT.name)
    expect(row('shared:day').textContent).toContain('Sat, March 13, 2027')
    expect(row('shared:day').textContent).toContain('2 documents, 3 places')
    expect(all('[role="row"]').map((node) => node.dataset.row)).toEqual([
      'document:plan.hwp',
      'document:notice.docx',
      'document:budget.xlsx',
      'document:ideas.xmind',
      'document:old/plan 2026.hwp',
    ])
    expect(doc('old/plan 2026.hwp').textContent).toContain('old')
    expect(doc('plan.hwp').textContent).toContain('Edited yesterday')
  })

  it('reads again once for changes that come together, and not for another project', async () => {
    await show()
    bundle.open.mockClear()
    act(() => {
      bundle.changed()
      bundle.changed()
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      bundle.changed('another')
    })
    await settle()
    expect(bundle.open).toHaveBeenCalledTimes(1)
    act(() => bundle.changed('another'))
    await settle()
    expect(bundle.open).toHaveBeenCalledTimes(1)
  })

  it('keeps the last answer until the next one, and never goes back to an older one', async () => {
    await show()
    const answers: ((snapshot: BundleSnapshot) => void)[] = []
    bundle.open.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
    act(() => bundle.changed())
    await settle()
    act(() => bundle.changed())
    await settle()
    expect(answers).toHaveLength(2)
    expect(all('[role="row"]')).toHaveLength(5)
    await act(async () => answers[1]!(snapshotOf({ shared: [sharedRow({ name: 'Newer' })] })))
    await act(async () => answers[0]!(snapshotOf({ shared: [sharedRow({ name: 'Older' })] })))
    expect(row('shared:day').textContent).toContain('Newer')
  })

  it('says when nothing could be read, and tries again', async () => {
    bundle.open.mockRejectedValueOnce(new Error('no'))
    await show()
    expect(one('[role="alert"]').textContent).toContain(shell('readFailed'))
    await click(button(shell('tryAgain')))
    expect(all('[role="row"]')).toHaveLength(5)
  })

  it('has the rows while it counts, and asks nothing about a value it has not looked for', async () => {
    await show({
      counting: true,
      shared: [sharedRow({ documents: 0, places: 0, nowhere: true })],
    })
    expect(all('[role="row"]')).toHaveLength(5)
    expect(row('shared:day').textContent).toContain(shared('counting'))
    expect(row('shared:day').textContent).not.toContain(shared('nowhere'))
    await update({ shared: [sharedRow()] })
    expect(row('shared:day').textContent).toContain('2 documents, 3 places')
  })

  it('says that the folder is gone, and still opens the settings', async () => {
    folder.project = { ...PROJECT, missing: true }
    await show()
    expect(all('[role="row"]')).toHaveLength(0)
    expect(text()).toContain('folder')
    await click(button(shell('settings')))
    expect(title()).toBe('Settings')
  })

  it.each(['newer', 'unwritable'] as const)('offers no change when it is %s', async (state) => {
    await show({
      [state]: true,
      suggestionCount: 2,
      made: [documentRow('plan.hwp')],
      shared: [
        sharedRow({
          nowhere: true,
          places: 0,
          oldPlaces: 0,
          link: {
            path: 'budget.xlsx',
            label: 'Total',
            status: 'ok',
            differs: false,
            changed: { from: '1', to: '2' },
          },
        }),
      ],
    })
    expect(text()).toContain(shell(state))
    for (const label of ['edit', 'add', 'pickDocuments', 'showSuggestions'] as const) {
      expect(hasButton(shared(label)), label).toBe(false)
    }
    for (const label of ['setWas', 'acceptLinked', 'unlink'] as const) {
      expect(hasButton(shared(label)), label).toBe(false)
    }
    expect(doc('plan.hwp').draggable).toBe(false)
    act(() => doc('plan.hwp').focus())
    await act(async () => void doc('plan.hwp').dispatchEvent(contextMenu()))
    expect(menuLabels()).not.toContain(documents('toReference'))
  })

  it('does not open the picking when it could not be kept', async () => {
    await show({ firstTime: true, unwritable: true, made: [] })
    expect(title()).toBeUndefined()
    expect(text()).toContain(documents('madeEmpty'))
  })
})

describe('the frame', () => {
  it('leaves the AI panel out while AI is off', async () => {
    await show()
    expect(all('.project-ai')).toHaveLength(1)
    act(() => root.unmount())
    root = createRoot(host)
    ;(window as unknown as Record<string, unknown>).aiOfficeEditorChoice = {
      get: async () => ({ off: [], aiFeatures: false, locked: false }),
      onChange: () => () => undefined,
    }
    await show({ shared: [sharedRow({ ai: false })] })
    expect(all('.project-ai')).toHaveLength(0)
    expect(text()).not.toContain('AI')
    await click(button(shared('edit')))
    expect(all('[role="switch"]')).toHaveLength(0)
  })

  it('goes back by ‹ and by Escape to what opened the view, one view at a time', async () => {
    await show({ shared: [sharedRow({ oldPlaces: 2 })] })
    const opener = button(shared('showOld'))
    await click(opener)
    expect(title()).toBe('Places to align')
    expect(document.activeElement?.textContent).toBe('Places to align')
    expect(all('[role="row"]')).toHaveLength(0)
    // another view takes the place of this one
    act(() => bundle.showView('settings'))
    await settle()
    expect(all('.project-view-head')).toHaveLength(1)
    expect(title()).toBe('Settings')
    await click(one('.project-back'))
    expect(title()).toBeUndefined()
    expect(document.activeElement).toBe(opener)
    await click(opener)
    await key('Escape')
    expect(title()).toBeUndefined()
    expect(document.activeElement).toBe(opener)
  })

  it('gives the focus to the row when what opened the view is gone', async () => {
    await show({ shared: [sharedRow({ oldPlaces: 2 })] })
    await click(button(shared('showOld')))
    await update({ shared: [sharedRow()] })
    await key('Escape')
    expect(document.activeElement).toBe(button(shared('edit')))
  })

  it('leaves Escape to the AI panel when it is pressed there', async () => {
    await show()
    await click(button(shell('settings')))
    await key('Escape', one('.project-ai'))
    expect(title()).toBe('Settings')
  })

  it('shows the view another window asks for, for its own project only', async () => {
    await show()
    act(() => bundle.showView('align', 'another'))
    await settle()
    expect(title()).toBeUndefined()
    act(() => bundle.showView('align'))
    await settle()
    expect(title()).toBe('Places to align')
    act(() => bundle.showView('documents'))
    await settle()
    expect(title()).toBeUndefined()
  })

  it('keeps what was being typed while another view is open', async () => {
    await show()
    await click(button(shared('edit')))
    await type(one('[data-field="name"]'), 'Event day')
    act(() => bundle.showView('settings'))
    await settle()
    await key('Escape')
    expect(one<HTMLInputElement>('[data-field="name"]').value).toBe('Event day')
  })

  it('stops listening when it goes', async () => {
    await show()
    act(() => root.render(null))
    expect(bundle.listeners.changed.size + bundle.listeners.view.size).toBe(0)
  })
})

describe('picking the documents', () => {
  const first = { firstTime: true, made: [], shared: [] }

  it('comes first, with the ticks main gave, and sends only what was picked', async () => {
    await show(first)
    expect(title()).toBe(documents('pickTitle'))
    expect(all('input').map((node) => (node as HTMLInputElement).checked)).toEqual([
      true,
      true,
      false,
    ])
    bundle.snapshot = snapshotOf()
    await click(button('Pick 2 documents'))
    expect(bundle.setRoles).toHaveBeenCalledExactlyOnceWith({
      projectId: PROJECT.id,
      documents: [
        { path: 'notice.docx', role: 'made' },
        { path: 'budget.xlsx', role: 'made' },
      ],
    })
    expect(title()).toBeUndefined()
    expect(all('[role="row"]')).toHaveLength(5)
  })

  it('has one tab stop and the arrow keys', async () => {
    await show(first)
    const boxes = all('input')
    expect(boxes.map((box) => box.tabIndex)).toEqual([0, -1, -1])
    act(() => boxes[0]!.focus())
    await key('ArrowDown')
    await key('End')
    expect(document.activeElement).toBe(boxes[2])
    expect(boxes.map((box) => box.tabIndex)).toEqual([-1, -1, 0])
    await click(boxes[2]!)
    expect(hasButton('Pick 3 documents')).toBe(true)
    for (const box of boxes) await click(box)
    expect(button('Pick 0 documents').disabled).toBe(true)
  })

  it.each(['button', 'Escape'])('is skipped by %s and can be opened again', async (how) => {
    await show(first)
    if (how === 'button') await click(button(documents('pickSkip')))
    else await key('Escape', document.body)
    expect(bundle.setRoles).not.toHaveBeenCalled()
    expect(title()).toBeUndefined()
    await click(button(shared('pickDocuments')))
    expect(title()).toBe(documents('pickTitle'))
    await key('Escape')
    expect(document.activeElement).toBe(button(shared('pickDocuments')))
  })

  it('comes back after the settings were looked at', async () => {
    await show(first)
    await click(button(shell('settings')))
    await key('Escape')
    expect(title()).toBe(documents('pickTitle'))
  })

  it('takes a document back only when it was one of them', async () => {
    await show({ made: [documentRow('notice.docx')] })
    await click(button(shared('pickDocuments')))
    await click(all('input')[0]!)
    await click(button('Pick 1 document'))
    expect(bundle.setRoles.mock.calls[0]![0].documents).toEqual([
      { path: 'notice.docx', role: 'reference' },
      { path: 'budget.xlsx', role: 'made' },
    ])
  })

  it('stays open with the reason when it could not be saved', async () => {
    await show(first)
    bundle.setRoles.mockResolvedValueOnce({ status: 'unwritable' })
    await click(button('Pick 2 documents'))
    expect(one('[role="alert"]').textContent).toBe(shell('failedUnwritable'))
    expect(title()).toBe(documents('pickTitle'))
  })

  it('lists files that came meanwhile, and keeps the ticks', async () => {
    await show(first)
    const paths = () => all('.project-pick').map((row) => row.title)
    const ticks = () => all<HTMLInputElement>('input').map((box) => box.checked)
    const before = await bundle.pickable({ projectId: PROJECT.id })
    await click(all('input')[0]!)
    const kept = ticks()
    bundle.pickable.mockResolvedValue([...before, { ...before[0]!, path: 'new.md', picked: true }])
    // the window came to the front again: main answers anew
    bundle.snapshot = { ...bundle.snapshot }
    act(() => bundle.changed())
    await settle()
    expect(paths()).toEqual([...before.map(({ path }) => path), 'new.md'])
    expect(ticks()).toEqual([...kept, true])
  })

  it('says when there is nothing to pick, or the list could not be read', async () => {
    bundle.pickable.mockRejectedValueOnce(new Error('no'))
    await show(first)
    expect(text()).toContain(shell('readFailed'))
    bundle.pickable.mockResolvedValueOnce([])
    await click(button(shell('tryAgain')))
    expect(text()).toContain(documents('pickNone'))
  })
})

describe('the shared content', () => {
  it('says to pick two documents, and offers what the documents repeat, in lines', async () => {
    await show({ made: [documentRow('plan.hwp')], shared: [], suggestionCount: 1 })
    expect(text()).toContain(shared('pickTwo'))
    expect(text()).toContain('Found 1 value that several documents repeat.')
    expect(hasButton(shared('add'))).toBe(true)
    await click(button(shared('showSuggestions')))
    expect(title()).toBe('Values the documents repeat')
    await key('Escape')
    await update({ suggestionCount: 0 })
    expect(text()).not.toContain(shared('pickTwo'))
    expect(hasButton(shared('showSuggestions'))).toBe(false)
  })

  it('tells the places on the document rows while its toggle is pressed', async () => {
    await show()
    const toggle = one('button.project-written')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(doc('plan.hwp').textContent).toContain('Date: 2 places')
    expect(doc('notice.docx').textContent).toContain('Date: 1 place')
    expect(doc('budget.xlsx').textContent).not.toContain('Date:')
    await click(toggle)
    expect(doc('plan.hwp').textContent).not.toContain('Date:')
  })

  it('tells old places with the way to them, and places to check only here', async () => {
    await show({ shared: [sharedRow({ oldPlaces: 5, checkPlaces: 2 }), sharedRow({ id: 'b' })] })
    expect(row('shared:day').textContent).toContain('5 old places')
    expect(row('shared:day').textContent).toContain('2 to check')
    expect(row('shared:b').textContent).not.toMatch(/old place|to check/)
  })

  it('says why a value is not sent to AI', async () => {
    await show({
      shared: [
        sharedRow({ id: 'a', ai: false }),
        sharedRow({ id: 'b', heldBack: { path: 'lists/people.xlsx' } }),
        sharedRow({ id: 'c' }),
      ],
    })
    expect(row('shared:a').textContent).toContain(shared('notSent'))
    expect(row('shared:b').textContent).toContain('(people.xlsx)')
    expect(row('shared:c').textContent).not.toContain('AI')
    await click(button(shared('edit'), row('shared:b')))
    const toggle = one<HTMLInputElement>('[role="switch"]')
    expect([toggle.checked, toggle.disabled]).toEqual([false, true])
  })

  describe('a value from a workbook', () => {
    const linked = (link: Partial<SharedLinkView>) =>
      show({
        shared: [
          sharedRow({
            id: 'sum',
            kind: 'amount',
            name: 'Budget',
            value: 1_250_000,
            currency: 'KRW',
            link: {
              path: 'money/budget.xlsx',
              label: 'Total',
              status: 'ok',
              differs: false,
              ...link,
            },
          }),
        ],
      })
    const said = () => one('.project-shared-note', row('shared:sum')).textContent

    it.each([
      [{}, 'From Total in budget.xlsx'],
      [{ differs: true }, 'Not the same as Total in budget.xlsx'],
      [{ status: 'lost' }, "Couldn't find the linked cell in budget.xlsx."],
      [{ status: 'empty' }, 'The linked cell in budget.xlsx is empty.'],
      [{ status: 'not-a-number' }, "can't be read"],
      [{ status: 'missing' }, "Couldn't find budget.xlsx."],
    ] as [Partial<SharedLinkView>, string][])('%j', async (link, sentence) => {
      await linked(link)
      expect(said()).toContain(sentence)
      expect(hasButton(shared('acceptLinked'))).toBe(false)
    })

    it('is taken over only by the button, and then the places open', async () => {
      await linked({ changed: { from: '1250000', to: '1180000' } })
      expect(said()).toContain('Now ₩1,180,000 in budget.xlsx')
      expect(bundle.acceptLinked).not.toHaveBeenCalled()
      await click(button(shared('acceptLinked')))
      expect(bundle.acceptLinked).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', id: 'sum' })
      expect(title()).toBe('Places to align')
    })

    it('is unlinked', async () => {
      await linked({})
      await click(button(shared('unlink')))
      expect(bundle.unlinkShared).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', id: 'sum' })
    })
  })

  describe('a value no document has', () => {
    const nowhere = () =>
      show({
        shared: [sharedRow({ kind: 'text', value: 'Hall B', nowhere: true, places: 0 })],
      })
    const field = () => one<HTMLInputElement>('[data-field="value"]')

    it('asks what the documents say now, and opens the places it finds', async () => {
      await nowhere()
      expect(row('shared:day').textContent).toContain(shared('nowhere'))
      await type(field(), 'Hall A')
      bundle.setWas.mockResolvedValueOnce({
        status: 'ok',
        id: 'day',
        sameAs: [],
        nowhere: false,
        toAlign: 3,
      })
      await click(button(shared('setWas')))
      expect(bundle.setWas).toHaveBeenCalledExactlyOnceWith({
        projectId: 'p1',
        id: 'day',
        raw: 'Hall A',
      })
      expect(title()).toBe('Places to align')
    })

    it('says when it cannot read that value, or finds it in no document either', async () => {
      await nowhere()
      await type(field(), 'x')
      bundle.setWas.mockResolvedValueOnce({ status: 'invalid', field: 'value' })
      await click(button(shared('setWas')))
      expect(one('[role="alert"]').textContent).toBe(shared('invalidText'))
      expect(field().getAttribute('aria-describedby')).toBe(one('[role="alert"]').id)
      bundle.setWas.mockResolvedValueOnce({
        status: 'ok',
        id: 'day',
        sameAs: [],
        nowhere: true,
        toAlign: 0,
      })
      await click(button(shared('setWas')))
      expect(one('[role="alert"]').textContent).toBe(shared('stillNowhere'))
      expect(field().value).toBe('x')
    })

    it('asks nothing before a document was picked', async () => {
      await show({ made: [], shared: [sharedRow({ nowhere: true, places: 0 })] })
      expect(text()).not.toContain(shared('nowhere'))
    })
  })
})

describe('adding and editing', () => {
  const field = (name: string) => one<HTMLInputElement>(`[data-field="${name}"]`)
  const kinds = () => all('input[type="radio"]')

  it('adds each kind through its own field', async () => {
    await show()
    await click(button(shared('add')))
    expect(document.activeElement).toBe(kinds()[0])
    expect(field('value').type).toBe('date')
    await click(kinds()[1]!)
    expect(field('value').type).toBe('time')
    await click(kinds()[3]!)
    await type(field('value'), 'City hall, room 2')
    await type(field('short'), 'City hall')
    await click(button(shared('saveNew')))
    expect(bundle.saveShared).toHaveBeenLastCalledWith({
      projectId: 'p1',
      shared: {
        kind: 'text',
        name: 'Text',
        raw: 'City hall, room 2',
        short: 'City hall',
        ai: true,
      },
    })
    expect(document.activeElement).toBe(button(shared('add')))

    await click(button(shared('add')))
    await click(kinds()[2]!)
    expect(field('currency').value).toBe('KRW')
    await type(field('name'), 'Budget')
    await type(field('value'), '1,180')
    await type(field('currency'), 'USD')
    await click(one('[role="switch"]'))
    await click(button(shared('saveNew')))
    expect(bundle.saveShared).toHaveBeenLastCalledWith({
      projectId: 'p1',
      shared: { kind: 'amount', name: 'Budget', raw: '1,180', currency: 'USD', ai: false },
    })
  })

  it('lets a short form go with the value it was short for', async () => {
    const hall = { kind: 'text' as const, value: 'City hall, room 2', short: 'City hall' }
    await show({ shared: [sharedRow(hall)] })
    const saved = () => bundle.saveShared.mock.lastCall![0].shared.short
    const change = async (value: string, short?: string) => {
      await click(button(shared('edit')))
      expect(field('short').value).toBe('City hall')
      await type(field('value'), value)
      if (short !== undefined) await type(field('short'), short)
      await click(button(shared('save')))
    }
    // still in it: the short form goes on
    await change('City hall, room 3')
    expect(saved()).toBe('City hall')
    // the documents would keep the old place under a short form that nobody chose for the new one
    await change('Culture center, room 3')
    expect(saved()).toBeUndefined()
    // written by the person, it is what they want
    await change('Culture center, room 3', 'City hall 2')
    expect(saved()).toBe('City hall 2')
  })

  it('changes an item in its place, without a choice of kind', async () => {
    await show()
    await click(button(shared('edit')))
    expect(kinds()).toHaveLength(0)
    expect(document.activeElement).toBe(field('value'))
    expect(field('value').value).toBe('2027-03-13')
    await type(field('value'), '2027-03-21')
    bundle.snapshot = snapshotOf({ shared: [sharedRow({ value: '2027-03-21' })] })
    await click(button(shared('save')))
    expect(bundle.saveShared).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      shared: { id: 'day', kind: 'date', name: 'Date', raw: '2027-03-21', ai: true },
    })
    expect(all('.project-editor')).toHaveLength(0)
    expect(row('shared:day').textContent).toContain('March 21')
    expect(document.activeElement).toBe(button(shared('edit')))
  })

  it.each([
    ['value', 'invalidDate'],
    ['name', 'invalidName'],
  ] as const)('shows what is wrong at the field: %s', async (name, sentence) => {
    await show()
    await click(button(shared('edit')))
    await type(field('name'), 'Event day')
    bundle.saveShared.mockResolvedValueOnce({ status: 'invalid', field: name })
    await click(button(shared('save')))
    expect(one('[role="alert"]').textContent).toBe(shared(sentence))
    expect(field(name).getAttribute('aria-invalid')).toBe('true')
    expect(field(name).getAttribute('aria-describedby')).toBe(one('[role="alert"]').id)
    expect(document.activeElement).toBe(field(name))
    expect(field('name').value).toBe('Event day')
  })

  it.each(['full', 'unwritable', 'newer', 'missing'] as const)(
    'keeps what was typed when it cannot be saved: %s',
    async (status) => {
      await show()
      await click(button(shared('add')))
      await type(field('name'), 'Event day')
      bundle.saveShared.mockResolvedValueOnce({ status })
      await click(button(shared('saveNew')))
      expect(one('[role="alert"]').textContent).not.toBe('')
      expect(field('name').value).toBe('Event day')
    },
  )

  it('tells of another item with the same value, and saves all the same', async () => {
    await show()
    await click(button(shared('edit')))
    bundle.saveShared.mockResolvedValueOnce({
      status: 'ok',
      id: 'day',
      sameAs: ['Contract date'],
      nowhere: false,
      toAlign: 0,
    })
    await click(button(shared('save')))
    expect(all('.project-editor')).toHaveLength(0)
    expect(row('shared:day').textContent).toContain(shared('sameAs', { names: 'Contract date' }))
  })

  it('opens the places of that item when some hold an old value now', async () => {
    await show()
    await click(button(shared('edit')))
    bundle.saveShared.mockResolvedValueOnce({
      status: 'ok',
      id: 'day',
      sameAs: [],
      nowhere: false,
      toAlign: 4,
    })
    await click(button(shared('save')))
    expect(title()).toBe('Places to align')
    await key('Escape')
    expect(all('.project-editor')).toHaveLength(0)
    expect(document.activeElement).toBe(button(shared('edit')))
  })

  it('saves once for two presses', async () => {
    await show()
    await click(button(shared('edit')))
    let answer: (result: object) => void = () => undefined
    bundle.saveShared.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const save = button(shared('save'))
    await click(save)
    await click(save)
    // nor while the new value is read
    let read: () => void = () => undefined
    bundle.open.mockImplementationOnce(
      () => new Promise((resolve) => (read = () => resolve(bundle.snapshot))),
    )
    await act(async () => answer({ status: 'ok', id: 'day', sameAs: [], toAlign: 0 }))
    await click(save)
    expect(bundle.saveShared).toHaveBeenCalledTimes(1)
    await act(async () => read())
    expect(all('.project-editor')).toHaveLength(0)
  })

  it('is left by Escape, which does not leave the screen', async () => {
    await show()
    await click(button(shared('edit')))
    const event = await key('Escape')
    expect(event.defaultPrevented).toBe(true)
    expect(all('.project-editor')).toHaveLength(0)
    expect(document.activeElement).toBe(button(shared('edit')))
    expect(bundle.saveShared).not.toHaveBeenCalled()
  })

  it('asks in one line before an item is taken off the list', async () => {
    await show()
    await click(button(shared('edit')))
    await click(button(shared('remove')))
    expect(text()).toContain(shared('removeAsk'))
    expect(document.activeElement).toBe(button(shared('removeNo')))
    await key('Escape')
    expect(bundle.removeShared).not.toHaveBeenCalled()
    await click(button(shared('remove')))
    bundle.snapshot = snapshotOf({ shared: [] })
    await click(button(shared('removeYes')))
    expect(bundle.removeShared).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', id: 'day' })
    expect(all('[data-row="shared:day"]')).toHaveLength(0)
    expect(document.activeElement).not.toBe(document.body)
  })
})

const contextMenu = (patch: MouseEventInit = {}) =>
  new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...patch })
const menuLabels = () => all('[role="menuitem"]').map((node) => node.textContent)

describe('the rows of documents', () => {
  it('tells one state with its button, the changed places beside it', async () => {
    await show({
      made: [
        documentRow('a.docx', { state: { kind: 'old', count: 3 }, changed: 9 }),
        documentRow('b.docx', { state: { kind: 'differs', shared: ['day'] }, changed: 1 }),
        documentRow('c.docx', { state: { kind: 'changed', count: 2 }, changed: 2 }),
        documentRow('d.docx', { state: { kind: 'blocked', why: 'signed' } }),
      ],
    })
    expect(doc('a.docx').textContent).toContain('3 old places')
    expect(doc('b.docx').textContent).toContain('Another value here: Date')
    expect(all('button', doc('c.docx')).map((node) => node.textContent)).toEqual(['Check', ''])
    expect(doc('d.docx').textContent).toContain(documents('whySigned'))
    expect(text()).toContain('3 documents to check')
    await click(button('9 changed places', doc('a.docx')))
    expect(title()).toBe('Changed places in a.docx')
    await key('Escape')
    await click(button(documents('showOld'), doc('a.docx')))
    expect(title()).toBe('Places to align')
    await key('Escape')
    await click(button(documents('confirm'), doc('c.docx')))
    expect(title()).toBe('Changed places in c.docx')
  })

  it.each(['align', 'keep'] as const)('answers a value written differently: %s', async (answer) => {
    await show({ made: [documentRow('b.docx', { state: { kind: 'differs', shared: ['day'] } })] })
    const ask = button(documents('differsAsk'))
    await click(ask)
    expect(ask.getAttribute('aria-expanded')).toBe('true')
    await click(button(documents(answer === 'align' ? 'differsAlign' : 'differsKeep')))
    expect(bundle.answerDiffers).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      path: 'b.docx',
      answer,
    })
    expect(title()).toBe(answer === 'align' ? 'Places to align' : undefined)
  })

  it('has a sentence for every refusal, and a button for those a person can act on', async () => {
    const refusals = Object.keys(REFUSALS) as DocumentRefusal[]
    await show({
      made: refusals.map((why) => documentRow(`${why}.docx`, { state: { kind: 'blocked', why } })),
    })
    for (const why of refusals) {
      const { step } = REFUSALS[why]
      const node = doc(`${why}.docx`)
      expect(node.textContent).toContain(documents(REFUSALS[why].why))
      expect(hasButton(documents('openDocument'), node), why).toBe(step === 'open')
      expect(hasButton(shell('tryAgain'), node), why).toBe(step === 'again')
    }
    await click(button(documents('openDocument'), doc('password.docx')))
    expect(bundle.openDocument).toHaveBeenCalledWith({ projectId: 'p1', path: 'password.docx' })
    bundle.open.mockClear()
    await click(button(shell('tryAgain'), doc('locked.docx')))
    expect(bundle.open).toHaveBeenCalledTimes(1)
  })

  it('names two materials and counts the rest', async () => {
    await show({
      made: [
        documentRow('a.docx', { madeFrom: ['Ideas'] }),
        documentRow('b.docx', { madeFrom: ['Ideas', 'Plan', 'Notes', 'List'] }),
      ],
    })
    expect(doc('a.docx').textContent).toContain('Made from Ideas')
    expect(doc('b.docx').textContent).toContain('Made from Ideas, Plan and 2 more')
  })

  it('tells once that the app moved a document here, for as long as the page is open', async () => {
    await show({ made: [documentRow('a.docx', { movedByApp: true }), documentRow('b.docx')] })
    expect(bundle.seenMove).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', path: 'a.docx' })
    await update({ made: [documentRow('a.docx'), documentRow('b.docx')] })
    expect(doc('a.docx').textContent).toContain(documents('moved'))
    expect(doc('b.docx').textContent).not.toContain(documents('moved'))
    expect(bundle.seenMove).toHaveBeenCalledTimes(1)
    await click(button(documents('toReferenceShort')))
    expect(bundle.setRoles).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      documents: [{ path: 'a.docx', role: 'reference' }],
    })
  })

  it('does not call a move seen under another view', async () => {
    await show()
    await click(button(shell('settings')))
    await update({ made: [documentRow('a.docx', { movedByApp: true })] })
    expect(bundle.seenMove).not.toHaveBeenCalled()
    await key('Escape')
    expect(bundle.seenMove).toHaveBeenCalledTimes(1)
  })

  it('shows the latest five reference documents and the way to the other files', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    await show({ made: [], reference: names.map((name) => documentRow(`${name}.pdf`)) })
    expect(all('[role="row"]')).toHaveLength(5)
    await click(button('43 other files in the folder'))
    expect(title()).toBe('Settings')
  })
})

describe('the rows by keyboard and pointer', () => {
  it('is one tab stop a list; the arrows go between rows, Tab to the buttons of one', async () => {
    await show({
      made: [
        documentRow('a.docx', { state: { kind: 'old', count: 1 } }),
        documentRow('b.docx', { state: { kind: 'old', count: 1 } }),
      ],
    })
    const stops = () => all('[role="grid"] [tabindex="0"]').map((node) => node.closest('li'))
    expect(new Set(stops())).toEqual(new Set([doc('a.docx'), doc('ideas.xmind')]))
    act(() => doc('a.docx').focus())
    await key('ArrowDown')
    expect(document.activeElement).toBe(doc('b.docx'))
    expect(new Set(stops())).toEqual(new Set([doc('b.docx'), doc('ideas.xmind')]))
    await key('ArrowDown')
    expect(document.activeElement).toBe(doc('b.docx'))
    await key('Home')
    expect(document.activeElement).toBe(doc('a.docx'))
    await key('End')
    act(() => button(documents('showOld'), doc('b.docx')).focus())
    await key('ArrowUp')
    expect(document.activeElement).toBe(doc('a.docx'))
  })

  it('opens by Enter and by two clicks, not from its buttons', async () => {
    await show({ made: [documentRow('sub/a.docx', { state: { kind: 'old', count: 1 } })] })
    const path = { projectId: 'p1', path: 'sub/a.docx' }
    act(() => doc('sub/a.docx').focus())
    await key('Enter')
    expect(bundle.openDocument).toHaveBeenLastCalledWith(path)
    const twice = () => new MouseEvent('dblclick', { bubbles: true })
    await act(async () => void one('.project-row-name', doc('sub/a.docx')).dispatchEvent(twice()))
    expect(bundle.openDocument).toHaveBeenCalledTimes(2)
    const inner = button(documents('showOld'), doc('sub/a.docx'))
    await key('Enter', inner)
    await act(async () => void inner.dispatchEvent(twice()))
    expect(bundle.openDocument).toHaveBeenCalledTimes(2)
  })

  it('says when a document could not be opened', async () => {
    await show()
    bundle.openDocument.mockResolvedValueOnce({ status: 'missing' })
    await key('Enter', doc('plan.hwp'))
    expect(one('.project-messages').textContent).toBe("Couldn't open plan.hwp.")
    expect(one('.project-messages').getAttribute('role')).toBe('alert')
  })

  it('looks into a document by the space bar, through the rows, and opens it from there', async () => {
    await show()
    act(() => doc('plan.hwp').focus())
    await key(' ')
    expect(preview).toHaveBeenLastCalledWith('D:\\work\\spring\\plan.hwp')
    await key('ArrowDown')
    expect(preview).toHaveBeenLastCalledWith('D:\\work\\spring\\notice.docx')
    await key(' ')
    expect(all('.ql-overlay')).toHaveLength(0)
    expect(document.activeElement).toBe(doc('notice.docx'))
    await key(' ')
    await key('Enter')
    expect(all('.ql-overlay')).toHaveLength(0)
    expect(bundle.openDocument).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      path: 'notice.docx',
    })
  })

  it('has a menu by the right button, the menu key and its own button', async () => {
    await show()
    const right = contextMenu({ button: 2, clientX: 40, clientY: 50 })
    await act(async () => void doc('plan.hwp').dispatchEvent(right))
    expect(right.defaultPrevented).toBe(true)
    expect(one('.project-menu-place').style.left).toBe('40px')
    expect(menuLabels()).toEqual([
      'Open',
      documents('toReference'),
      documents('hideFromAi'),
      'Make a new document from this file',
      'Show in folder',
    ])
    expect(document.activeElement?.textContent).toBe('Open')
    await key('ArrowDown')
    expect(document.activeElement?.textContent).toBe(documents('toReference'))
    await key('End')
    await key('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Open')
    await key('Escape')
    expect(menuLabels()).toEqual([])
    expect(document.activeElement).toBe(doc('plan.hwp'))
    // the menu key sends the same event without a button
    await act(async () => void doc('plan.hwp').dispatchEvent(contextMenu()))
    expect(menuLabels()).toHaveLength(5)
    act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(menuLabels()).toEqual([])
    await click(one('[aria-haspopup="menu"]', doc('ideas.xmind')))
    expect(menuLabels()[1]).toBe(documents('toMade'))
  })

  const choose = async (path: string, label: string) => {
    act(() => doc(path).focus())
    await act(async () => void doc(path).dispatchEvent(contextMenu()))
    await click(button(label, one('[role="menu"]')))
  }

  it('does what the menu says', async () => {
    await show()
    await choose('old/plan 2026.hwp', 'Show in folder')
    expect(revealPath).toHaveBeenCalledExactlyOnceWith('D:\\work\\spring\\old\\plan 2026.hwp')
    await choose('plan.hwp', 'Make a new document from this file')
    expect(openWithPaths).toHaveBeenCalledExactlyOnceWith(['D:\\work\\spring\\plan.hwp'])
    await choose('plan.hwp', 'Open')
    expect(bundle.openDocument).toHaveBeenCalledTimes(1)
  })

  it('moves a document to the other list and keeps the focus on it', async () => {
    await show()
    bundle.snapshot = snapshotOf({
      made: [documentRow('plan.hwp'), documentRow('budget.xlsx')],
      reference: [documentRow('notice.docx'), documentRow('ideas.xmind')],
    })
    await choose('notice.docx', documents('toReference'))
    expect(bundle.setRoles).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      documents: [{ path: 'notice.docx', role: 'reference' }],
    })
    expect(document.activeElement).toBe(doc('notice.docx'))
    expect(doc('notice.docx').closest('section')?.textContent).toContain(documents('reference'))
  })

  it('keeps a document from AI, says where to undo it, and keeps the focus in the lists', async () => {
    await show()
    bundle.snapshot = snapshotOf({ made: [documentRow('notice.docx'), documentRow('budget.xlsx')] })
    await choose('plan.hwp', documents('hideFromAi'))
    expect(folder.addIgnore).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      relPath: 'plan.hwp',
    })
    expect(one('.project-messages').textContent).toBe(documents('hidden', { name: 'plan.hwp' }))
    expect(document.activeElement).toBe(doc('notice.docx'))
  })

  it('says why a move did not work', async () => {
    await show()
    bundle.setRoles.mockResolvedValueOnce({ status: 'unwritable' })
    await choose('plan.hwp', documents('toReference'))
    expect(one('.project-messages').textContent).toBe(shell('failedUnwritable'))
  })

  it('changes the role of a row dropped on the other section only', async () => {
    await show()
    const drag = (name: string, node: Element) => {
      const event = new Event(name, { bubbles: true, cancelable: true })
      Object.assign(event, { dataTransfer: { setData: vi.fn() } })
      act(() => void node.dispatchEvent(event))
      return event
    }
    const [made, reference] = [doc('plan.hwp'), doc('ideas.xmind')]
    drag('dragstart', made)
    expect(text()).toContain(documents('referenceDrop'))
    expect(drag('dragover', doc('budget.xlsx')).defaultPrevented).toBe(false)
    drag('drop', doc('budget.xlsx'))
    expect(bundle.setRoles).not.toHaveBeenCalled()
    expect(drag('dragover', reference).defaultPrevented).toBe(true)
    drag('drop', reference)
    await settle()
    expect(bundle.setRoles).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      documents: [{ path: 'plan.hwp', role: 'reference' }],
    })
    drag('dragstart', made)
    drag('dragend', made)
    expect(text()).not.toContain(documents('referenceDrop'))
  })
})

describe('in Korean', () => {
  it('says values, places and states the way Korean documents do', async () => {
    await show({ shared: [sharedRow({ oldPlaces: 5 })] }, 'ko')
    expect(row('shared:day').textContent).toContain('2027년 3월 13일(토)')
    expect(row('shared:day').textContent).toContain('문서 2개, 3곳')
    expect(row('shared:day').textContent).toContain('옛 내용 5곳')
    expect(doc('plan.hwp').textContent).toContain('어제 고침')
  })
})
