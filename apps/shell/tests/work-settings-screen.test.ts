/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { defaultAiSettings, type AiSettings } from '@genoffice/ai-provider'
import type { SubscriptionStatusMap } from '@genoffice/ai-provider/browser'
import type { WorkSettings } from '@genoffice/project-store/work-api'
import { READY } from './helpers/fake-project-ai'
import { PLAN, workOf } from './helpers/fake-project-work'
import { WorkPage } from './helpers/work-page'
import { exactAi } from '../src/shared/project-ai-pick'
import { editText, panelText, workText } from '../src/renderer/src/project/work/work-text'

/** "Handing over work" in the settings of a project: each change is written, and what is picked is exact */

const page = WorkPage.use({ hasChat: true })
const tx = (key: Parameters<typeof panelText>[1], params?: Parameters<typeof panelText>[2]) =>
  panelText('en', key, params)
const work = (key: Parameters<typeof workText>[1]) => workText('en', key)

const withSettings = (patch: Partial<WorkSettings>) => {
  const empty = workOf([])
  return { ...empty, settings: { ...empty.settings, ...patch } }
}
const open = async (patch: Partial<WorkSettings> = {}): Promise<void> => {
  await page.show(withSettings(patch))
  await page.click(page.button('Settings'))
  await page.click(page.button(tx('title')))
}
const pane = () => page.one('.settings-pane')
const set = (name: string) => {
  const rows = page
    .all('.work-set', pane())
    .filter((node) => node.querySelector('.work-set-name')?.textContent === name)
  if (rows.length !== 1) throw new Error(`${rows.length} rows "${name}"`)
  return rows[0]!
}
const saved = () => page.work.setSettings.mock.calls.map(([{ settings }]) => settings)
const options = async (name: string) => {
  await page.click(page.dropdown(name))
  const found = page.all<HTMLElement>('[role="option"]')
  const read = found.map((node) => ({
    label: node.textContent,
    disabled: (node as HTMLButtonElement).disabled,
  }))
  await page.click(page.dropdown(name))
  return read
}

const LOCAL = {
  id: 'pc',
  name: 'My PC',
  baseUrl: 'http://localhost:1234/v1',
  apiKey: '',
  model: 'small',
  kind: 'local' as const,
  modelProfiles: { small: { tools: false } },
}
const ON_PC = exactAi(
  { ...defaultAiSettings(), customEndpoints: [LOCAL], customEndpoint: LOCAL.id },
  'custom',
)
/** Claude and Codex signed in, an OpenAI key, a server on this PC whose model calls no tools */
const connectAll = (): void => {
  page.subscription.statuses.mockResolvedValue({
    ...READY,
    codex: { provider: 'codex', state: 'ready', meteredAccepted: false },
  } as SubscriptionStatusMap)
  const { settings } = page.office
  settings.providers.openai = { apiKey: 'sk-1', model: 'gpt-5' }
  settings.customEndpoints = [LOCAL] as AiSettings['customEndpoints']
  settings.customEndpoint = LOCAL.id
}

beforeEach(() => localStorage.clear())

describe('the section', () => {
  it('stands between General and Instructions, and not at all while AI is off', async () => {
    await open()
    const tabs = () => page.all('[role="tab"]').map((node) => node.textContent)
    expect(tabs()).toEqual([
      'General',
      'Handing over work',
      'Instructions',
      'Memory',
      'Files',
      'Chats',
    ])
    page.turnAi(false)
    act(() => page.root.unmount())
    page.remount()
    await page.show()
    await page.click(page.button('Settings'))
    expect(tabs()).toEqual(['General', 'Instructions', 'Memory', 'Files'])
  })

  it('opens where another view asks for the AI to be changed', async () => {
    await page.show()
    act(() => page.chat.showScreen())
    await open()
    expect(pane().dataset.section).toBe('work')
  })
})

describe('how documents are written', () => {
  it('is written with every change, and [Documents at the same time] is there only then', async () => {
    await open()
    const names = () => page.all('.work-set-name', pane()).map((node) => node.textContent)
    expect(names()).not.toContain(tx('cap'))
    await page.pick(editText('en', 'orderBoth'), work('together'))
    expect(names()).toContain(tx('cap'))
    await page.pick(tx('cap'), 'Up to 2')
    await page.click(page.one('input', set(tx('ask'))))
    await page.click(page.one('input', set(tx('awake'))))
    await page.click(page.one('input', set(tx('notify'))))
    expect(saved()).toEqual([
      { mode: 'together' },
      { cap: 2 },
      { ask: false },
      { stayAwake: false },
      { notify: false },
    ])
  })

  it('goes back and says so when it could not be saved', async () => {
    await open()
    page.work.setSettings.mockRejectedValueOnce(new Error('no disk'))
    const box = page.one<HTMLInputElement>('input', set(tx('ask')))
    expect(box.checked).toBe(true)
    await page.click(box)
    expect(box.checked).toBe(true)
    expect(page.one('.project-messages', pane()).textContent).toBe(tx('settingFailed'))
    await page.click(box)
    expect(box.checked).toBe(false)
    expect(page.one('.project-messages', pane()).textContent).toBe('')
  })

  it('is what the plan starts with, and what the plan was started with shows here', async () => {
    await page.show({ ...withSettings({}), plan: PLAN })
    await page.click(page.button('Settings'))
    await page.click(page.button(tx('title')))
    await page.pick(editText('en', 'orderBoth'), work('together'))
    await page.key('Escape')
    await page.click(page.button(work('viewPlan')))
    expect(
      page.all<HTMLInputElement>('input[type="radio"]').map((n) => (n as HTMLInputElement).checked),
    ).toEqual([false, true])
    await page.key('Escape')
    await page.update(withSettings({ mode: 'turn', ask: false }))
    await page.click(page.button('Settings'))
    expect(page.dropdown(editText('en', 'orderBoth')).textContent).toBe(work('turn'))
    expect(page.one<HTMLInputElement>('input', set(tx('ask'))).checked).toBe(false)
  })
})

describe('the two AIs', () => {
  it('list what is connected under the names of the AI settings, and what costs by use', async () => {
    connectAll()
    await open()
    expect((await options(tx('talkAi'))).map(({ label }) => label)).toEqual([
      'The AI chosen in Settings · Claude',
      'Claude · Subscription',
      'Codex · Subscription',
      'OpenAI · gpt-5 · Paid',
      'My PC · small',
    ])
    const write = await options(tx('writeAi'))
    expect(write[0]!.label).toBe(tx('writeAiSame'))
    expect(write.filter(({ disabled }) => disabled)).toEqual([
      { label: "My PC · small · can't make documents", disabled: true },
    ])
  })

  it('store exactly what was picked, and the first entry stands for none', async () => {
    connectAll()
    await open()
    await page.pick(tx('talkAi'), 'OpenAI · gpt-5 · Paid')
    await page.pick(tx('writeAi'), 'Codex · Subscription')
    await page.pick(tx('talkAi'), 'My PC · small')
    await page.pick(tx('writeAi'), tx('writeAiSame'))
    expect(saved()).toEqual([
      { talkAi: { provider: 'openai', model: 'gpt-5' } },
      { writeAi: { provider: 'codex' } },
      { talkAi: ON_PC },
      { writeAi: null },
    ])
  })

  it('keep the picked model when the app uses another one of that company', async () => {
    connectAll()
    await open({ talkAi: { provider: 'openai', model: 'gpt-old' } })
    expect(page.dropdown(tx('talkAi')).textContent).toBe('OpenAI · gpt-old · Paid')
    expect(set(tx('talkAi')).textContent).toContain('you are charged for what you use')
    expect((await options(tx('talkAi'))).map(({ label }) => label)).toContain(
      'OpenAI · gpt-5 · Paid',
    )
  })

  it('show a pick that cannot be used as that, and offer the AI settings', async () => {
    await open({ writeAi: { provider: 'codex' } })
    expect(page.dropdown(tx('writeAi')).textContent).toBe('Codex · cannot be used right now')
    expect(set(tx('writeAi')).textContent).toContain(tx('aiUnusable'))
    const own = (await options(tx('writeAi'))).at(-1)
    expect(own).toEqual({ label: 'Codex · cannot be used right now', disabled: true })
    await page.click(page.button('Open AI settings', set(tx('writeAi'))))
    expect(page.office.openAiModelSettings).toHaveBeenCalledTimes(1)
  })

  it('show a server whose address changed as one that cannot be used', async () => {
    connectAll()
    const { settings } = page.office
    settings.customEndpoints = [{ ...LOCAL, baseUrl: 'https://paid.example/v1' }]
    await open({ talkAi: ON_PC })
    expect(page.dropdown(tx('talkAi')).textContent).toContain('cannot be used right now')
    expect(set(tx('talkAi')).textContent).toContain(tx('aiUnusable'))
    // the server as it is now is another entry, for the person to pick
    expect((await options(tx('talkAi'))).map(({ label }) => label)).toContain('My PC · small')
  })

  it('tell when the documents go to two companies, and only then', async () => {
    connectAll()
    await open({ writeAi: { provider: 'codex' } })
    const said = () => set(tx('writeAi')).textContent
    expect(said()).toContain(tx('bothCompanies', { names: 'Claude and Codex' }))
    // the same company under another connection
    await page.update(
      withSettings({
        talkAi: { provider: 'openai', model: 'gpt-5' },
        writeAi: { provider: 'codex' },
      }),
    )
    expect(said()).not.toContain('both companies')
    // what stays on this PC goes to no company
    await page.update(
      withSettings({
        talkAi: ON_PC,
        writeAi: { provider: 'codex' },
      }),
    )
    expect(said()).not.toContain('both companies')
  })

  it.each(['antigravity', 'copilot'])('say that %s always shows the plan', async (provider) => {
    page.subscription.statuses.mockResolvedValue({
      ...READY,
      [provider]: { provider, state: 'ready', meteredAccepted: false },
    } as SubscriptionStatusMap)
    await open({ talkAi: { provider } })
    expect(set(tx('writeAi')).textContent).toContain('the plan is always shown')
    expect(set(tx('talkAi')).textContent).not.toContain('the plan is always shown')
  })

  it('say when the model of the conversation cannot write documents either', async () => {
    connectAll()
    await open({ talkAi: ON_PC })
    expect(set(tx('writeAi')).textContent).toContain(tx('writeAiNoTools'))
  })
})
