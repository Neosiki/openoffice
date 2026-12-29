/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectFolderApi } from '@genoffice/project-store'
import type { ProjectBundleApi } from '@genoffice/project-store/bundle-api'
import { applyAiPanelPrefs, DEFAULT_AI_PANEL_PREFS } from '@genoffice/ui'
import { defaultAiSettings } from '@genoffice/ai-provider'
import type { HomeApi } from '../src/shared/home-api'
import { projectTabText } from '../src/renderer/src/i18n/project-tab'
import { LocaleProvider } from '../src/renderer/src/locale'
import { ProjectApp } from '../src/renderer/src/project/ProjectApp'
import { fakeAiOffice, fakeChatBridge, fakeSubscription } from './helpers/fake-project-ai'
import { fakeBundleBridge, fakeFolderBridge, PROJECT } from './helpers/fake-project-bundle'

/** The AI panel in a project's tab: an answer outlives whatever the tab shows, and nothing starts by itself */

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const page = window as unknown as Record<string, unknown>
let host: HTMLDivElement
let root: Root
let bundle: ReturnType<typeof fakeBundleBridge>
let chat: ReturnType<typeof fakeChatBridge>
let folder: ReturnType<typeof fakeFolderBridge> & ReturnType<typeof fakeChatBridge>
let office: ReturnType<typeof fakeAiOffice>

const DETAIL = {
  project: PROJECT,
  trust: 'use',
  settings: { memoryEnabled: true, readAgentsFiles: true },
  instructions: 'Write formally.',
  agents: null,
  claude: null,
  memory: '- The deadline is Friday.\n',
  memoryEntries: ['The deadline is Friday.'],
  memoryChars: 30,
  memoryConflictCopies: [],
}

beforeEach(() => {
  localStorage.clear()
  applyAiPanelPrefs(DEFAULT_AI_PANEL_PREFS)
  bundle = fakeBundleBridge()
  chat = fakeChatBridge(PROJECT.id)
  const frame = fakeFolderBridge()
  // the frame reads its project through its own object
  folder = Object.assign(frame, chat, {
    getProjectDetail: vi.fn(async () => DETAIL),
  }) as typeof folder
  office = fakeAiOffice()
  window.projectBundleApi = bundle as unknown as ProjectBundleApi
  window.projectFolderApi = folder as unknown as ProjectFolderApi
  window.aiOffice = office as unknown as HomeApi
  page.aiOfficeSubscription = fakeSubscription()
  Element.prototype.scrollTo = () => undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.projectBundleApi
  delete window.projectFolderApi
  for (const name of ['aiOfficeSubscription', 'aiOfficeEditorChoice', 'aiOfficeSplit']) {
    delete page[name]
  }
  document.documentElement.style.removeProperty('--ui-scale')
  document.documentElement.removeAttribute('dir')
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 70))
  })
async function show(): Promise<void> {
  await act(async () => {
    const app = createElement(ProjectApp, { projectId: PROJECT.id })
    root.render(createElement(LocaleProvider, { initial: 'en', children: app }))
  })
  await settle()
}
const one = <T extends HTMLElement = HTMLElement>(selector: string) =>
  host.querySelector<T>(selector)
async function click(target: HTMLElement | null): Promise<void> {
  expect(target).not.toBeNull()
  await act(async () => target!.click())
  await settle()
}
async function ask(text: string): Promise<void> {
  const box = one<HTMLTextAreaElement>('.project-ai textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(one('.project-ai .ai-send-btn:not(.ai-stop-btn)'))
}
async function answer(chunk: Parameters<typeof office.answer>[0]): Promise<void> {
  await act(async () => office.answer(chunk))
  await settle()
}
const button = (label: string) =>
  [...host.querySelectorAll('button')].find(
    (each) => each.textContent?.trim() === label || each.getAttribute('aria-label') === label,
  ) ?? null
const ai = (key: 'open' | 'collapse') => projectTabText('en', 'ai', key)
const panelShown = () => !one('.project-ai-panel')!.hidden
const sectionShown = () => one('.project-view:not([hidden]) .settings-pane')?.dataset.section

describe('an answer', () => {
  it('goes on under every view of the middle and behind the rail', async () => {
    await show()
    await ask('What is still open?')
    expect(office.aiStream).toHaveBeenCalledTimes(1)
    await answer({ type: 'delta', text: 'The hall' })
    await click(button('Settings'))
    await click(button(ai('collapse')))
    expect(panelShown()).toBe(false)
    act(() => bundle.showView('align'))
    await answer({ type: 'delta', text: ' and the budget.' })
    await answer({ type: 'done' })
    expect(office.aiStreamCancel).not.toHaveBeenCalled()
    expect(chat.runs).toEqual([true, false])
    expect(folder.appendChat.mock.calls.map(([record]) => record)).toEqual([
      expect.objectContaining({ role: 'user', text: 'What is still open?' }),
      expect.objectContaining({ role: 'assistant', text: 'The hall and the budget.' }),
    ])
    await click(button(ai('open')))
    expect(one('.project-ai')!.textContent).toContain('The hall and the budget.')
  })

  it('goes on while the project gets a new name or loses its folder', async () => {
    await show()
    await ask('What is still open?')
    folder.project = { ...PROJECT, name: 'Autumn workshop', missing: true }
    act(() => folder.changed())
    await settle()
    expect(one('h1')!.textContent).toBe('Autumn workshop')
    await answer({ type: 'delta', text: 'The hall.' })
    await answer({ type: 'done' })
    expect(one('.project-ai')!.textContent).toContain('The hall.')
  })

  it('stops, and main hears it, when the project leaves the list or AI is turned off', async () => {
    let changed!: (choice: object) => void
    page.aiOfficeEditorChoice = {
      get: async () => ({ off: [], aiFeatures: true, locked: false }),
      onChange: (listener: typeof changed) => {
        changed = listener
        return () => undefined
      },
    }
    await show()
    await ask('What is still open?')
    act(() => changed({ off: [], aiFeatures: false, locked: false }))
    await settle()
    expect(one('.project-ai')).toBeNull()
    expect(office.aiStreamCancel).toHaveBeenCalledTimes(1)
    expect(chat.runs).toEqual([true, false])
    act(() => changed({ off: [], aiFeatures: true, locked: false }))
    await settle()
    await ask('And now?')
    folder.project = null
    act(() => folder.changed())
    await settle()
    expect(one('.project-ai')).toBeNull()
    expect(host.textContent).toBe(projectTabText('en', 'settings', 'gone'))
    expect(chat.runs).toEqual([true, false, true, false])
  })
})

describe('opening the tab', () => {
  it('asks no AI, starts no program and reads no context', async () => {
    await show()
    expect(office.aiStream).not.toHaveBeenCalled()
    expect(folder.readContext).not.toHaveBeenCalled()
    const subscription = page.aiOfficeSubscription as ReturnType<typeof fakeSubscription>
    expect(subscription.recheck).not.toHaveBeenCalled()
    expect(chat.runs).toEqual([])
  })
})

describe('what is asked for from elsewhere', () => {
  it('opens a chat asked at home before, and unfolds the panel for it', async () => {
    await show()
    await click(button(ai('collapse')))
    act(() => chat.showChat('old'))
    await settle()
    expect(panelShown()).toBe(true)
    expect(folder.openChat).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'old' }))
    expect(one('.project-ai')!.textContent).toContain('An old question')
  })

  it('shows a section of the settings, or the documents without one, for this project only', async () => {
    await show()
    act(() => chat.showScreen('memory'))
    await settle()
    expect(sectionShown()).toBe('memory')
    act(() => chat.showScreen('instructions', 'another'))
    await settle()
    expect(sectionShown()).toBe('memory')
    act(() => chat.showScreen())
    await settle()
    expect(sectionShown()).toBeUndefined()
  })

  it('[View] of the instructions opens them, and of the shared content the documents', async () => {
    chat.notices = [{ kind: 'instructions-changed' }, { kind: 'shared-changed' }]
    folder.notices = chat.notices
    await show()
    await ask('What is still open?')
    await click(one('[data-notice="instructions-changed"] button'))
    expect(sectionShown()).toBe('instructions')
    await click(one('[data-notice="shared-changed"] button'))
    expect(sectionShown()).toBeUndefined()
  })

  it('follows a change of the interface language', async () => {
    await show()
    act(() => office.switchLanguage('ko'))
    await settle()
    expect(button('설정')).not.toBeNull()
    expect(document.documentElement.lang).toBe('ko-KR')
  })
})

describe('the first-connection notice', () => {
  it('stands in the panel, which unfolds when [Tidy up] waits behind it', async () => {
    office.settings = defaultAiSettings()
    await show()
    await click(button(ai('collapse')))
    act(() => chat.showScreen('memory'))
    await settle()
    await click(button('Tidy up'))
    expect(panelShown()).toBe(true)
    expect(office.aiStream).not.toHaveBeenCalled()
    await click(one('.project-ai .ai-sub-notice button'))
    expect(one('.project-ai .ai-sub-notice')).toBeNull()
    expect(office.settings).toMatchObject({ subscriptionNoticeSeen: true })
  })
})

describe('the panel’s place', () => {
  const press = (type: string, clientX: number) =>
    act(async () => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX })
      Object.assign(event, { pointerId: 1 })
      one('.ai-panel-resizer')!.dispatchEvent(event)
    })
  const drag = async (to: number) => {
    HTMLElement.prototype.setPointerCapture = () => undefined
    await press('pointerdown', 360)
    await press('pointermove', to)
    await press('pointerup', to)
  }
  const width = () => one('.project-ai')!.style.width

  it('starts as wide as it was left, folded if it was, and as the settings say', async () => {
    window.innerWidth = 1200
    await show()
    expect(width()).toBe('360px')
    await drag(500)
    expect(width()).toBe('500px')
    await click(button(ai('collapse')))
    act(() => root.unmount())
    root = createRoot(host)
    await show()
    expect(panelShown()).toBe(false)
    await click(button(ai('open')))
    expect(width()).toBe('500px')
    act(() => root.unmount())
    root = createRoot(host)
    applyAiPanelPrefs({ ...DEFAULT_AI_PANEL_PREFS, openInNewDocs: false })
    await show()
    expect(panelShown()).toBe(false)
  })

  it('is dragged in the pixels of a scaled interface, from either side', async () => {
    window.innerWidth = 1200
    document.documentElement.style.setProperty('--ui-scale', '1.5')
    await show()
    await drag(600)
    expect(width()).toBe('400px')
    applyAiPanelPrefs({ ...DEFAULT_AI_PANEL_PREFS, side: 'right' })
    await drag(750)
    expect(width()).toBe('300px')
  })

  it('is on the other side in a right-to-left window', async () => {
    window.innerWidth = 1200
    document.documentElement.dir = 'rtl'
    await show()
    await drag(700)
    expect(width()).toBe('500px')
    applyAiPanelPrefs({ ...DEFAULT_AI_PANEL_PREFS, side: 'right' })
    await drag(400)
    expect(width()).toBe('400px')
  })

  it('folds while the other pane of a split is in use', async () => {
    let role!: (next: string | null) => void
    const requestFocus = vi.fn()
    page.aiOfficeSplit = {
      getRole: async () => 'secondary',
      onRoleChanged: (listener: typeof role) => {
        role = listener
        return () => undefined
      },
      requestFocus,
      reportFocus: () => undefined,
    }
    await show()
    expect(panelShown()).toBe(false)
    await click(button(ai('open')))
    expect(requestFocus).toHaveBeenCalledTimes(1)
    act(() => role('focus'))
    expect(panelShown()).toBe(true)
  })
})
