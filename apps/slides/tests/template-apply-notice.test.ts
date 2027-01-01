/**
 * AI panel template-selection notice and one-click existing-slide restyle action:
 * - On an empty deck, picking a template shows `aiTplAppliesOnGenerate` without
 *   the existing-slide action button.
 * - On a non-empty deck, picking a template shows `aiTplAppliesToNew` with the
 *   inline `[data-template-apply-existing]` button; clicking it starts an AI run
 *   with `aiTplApplyExistingPrompt` and clears the notice.
 * - The wording and the button follow the deck as it is now, not as it was when
 *   the template was picked.
 * - The notice is hidden while a request runs and comes back when the request
 *   failed, so the apply action is not lost to a failure.
 * - Removing the template chip clears the notice in both modes.
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'
import { listSlideTemplates } from '@genoffice/pipelines/slides/templates'

// react-konva's node entry requires the native 'canvas' package; nothing here draws
vi.mock('react-konva', () => {
  const stub = () => null
  return {
    Stage: stub,
    Layer: stub,
    Rect: stub,
    Group: stub,
    Transformer: stub,
    Line: stub,
    Arrow: stub,
    Text: stub,
    Ellipse: stub,
    Image: stub,
    Path: stub,
    Circle: stub,
    Arc: stub,
  }
})

import { LocaleProvider } from '../src/renderer/i18n/locale'
import { strings } from '../src/renderer/i18n/strings'
import { clearTemplateCoverCache } from '../src/renderer/ai/template-cover'
import {
  normalizeTemplateSelection,
  type TemplateSelection,
} from '../src/shared/template-selection'
import { AiPanel } from '../src/renderer/ai/AiPanel'
import {
  AI_PROVIDERS,
  type AiSettings,
  type AiStreamChunk,
  type AiStreamRequest,
} from '../src/shared/ipc'

const TEMPLATES = listSlideTemplates()
type Dict = (typeof strings)['en']
const str = (lang: Lang, key: keyof Dict): string => (strings[lang] as Dict)[key] as string

interface FakeSlidesApi {
  api: Record<string, ReturnType<typeof vi.fn>>
  streamRequests: AiStreamRequest[]
  /** the next request ends in an error instead of an answer */
  fails: boolean
}

let fake: FakeSlidesApi

function installSlidesApi(): FakeSlidesApi {
  let stored: TemplateSelection | null = null
  let clock = 1
  const streamListeners = new Set<(chunk: AiStreamChunk) => void>()
  const streamRequests: AiStreamRequest[] = []
  const state = { fails: false }

  const api: Record<string, ReturnType<typeof vi.fn>> = {
    getTemplateSelection: vi.fn(async () => stored),
    setTemplateSelection: vi.fn(async (input: unknown) => {
      stored =
        input === null
          ? null
          : (normalizeTemplateSelection(
              input as Parameters<typeof normalizeTemplateSelection>[0],
              ++clock,
            ) ?? stored)
      return stored
    }),
    loadStyleTemplate: vi.fn(async () => ({ ok: false })),
    listStyleTemplates: vi.fn(async () => []),
    renderTemplatePreview: vi.fn(async () => null),
    openTemplateFontsFolder: vi.fn(async () => true),
    privateFontFaces: vi.fn(async () => []),
    privateFontData: vi.fn(async () => null),
    onLanguageChanged: vi.fn(() => () => {}),
    onFontsChanged: vi.fn(() => () => {}),
    getAiDefaultFonts: vi.fn(async () => null),
    beginHistoryBatch: vi.fn(async () => false),
    endHistoryBatch: vi.fn(async () => null),
    aiLogRunFailure: vi.fn(async () => undefined),
    onAiStream: vi.fn((handler: (chunk: AiStreamChunk) => void) => {
      streamListeners.add(handler)
      return () => streamListeners.delete(handler)
    }),
    aiStream: vi.fn(async (req: AiStreamRequest) => {
      streamRequests.push(req)
      const fails = state.fails
      queueMicrotask(() => {
        for (const listener of streamListeners) {
          if (fails) {
            listener({
              requestId: req.requestId,
              type: 'error',
              error: 'The request could not be sent.',
            })
            continue
          }
          listener({ requestId: req.requestId, type: 'delta', text: 'Done.' })
          listener({ requestId: req.requestId, type: 'done', stopReason: 'end_turn' })
        }
      })
    }),
    aiStreamCancel: vi.fn(async () => undefined),
  }

  Object.defineProperty(window, 'slidesApi', { configurable: true, value: api })
  return {
    api,
    streamRequests,
    get fails() {
      return state.fails
    },
    set fails(value: boolean) {
      state.fails = value
    },
  }
}

const mounted: Array<{ root: Root; container: HTMLElement }> = []

function mount(element: ReactElement, lang: Lang = 'en'): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(createElement(LocaleProvider, { initial: lang, children: element })))
  mounted.push({ root, container })
  return container
}

/** The same panel with other props: its state is kept, as when the deck changes under it */
function rerender(container: HTMLElement, element: ReactElement, lang: Lang = 'en'): void {
  const entry = mounted.find((m) => m.container === container)!
  act(() => entry.root.render(createElement(LocaleProvider, { initial: lang, children: element })))
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

const configuredSettings: AiSettings = {
  provider: 'anthropic',
  providers: Object.fromEntries(
    AI_PROVIDERS.map((p) => [
      p.id,
      { apiKey: p.id === 'anthropic' ? 'test-key' : '', model: p.defaultModel },
    ]),
  ) as AiSettings['providers'],
}

function panelProps(overrides: Record<string, unknown> = {}) {
  return {
    slides: [],
    current: 0,
    selectedIds: [],
    images: new Map<string, HTMLImageElement>(),
    applySlide: vi.fn(),
    applyDeck: vi.fn(),
    fitWidthPx: 960,
    settings: configuredSettings,
    open: true,
    onExpand: () => {},
    onCollapse: () => {},
    ...overrides,
  }
}

const gallery = () => document.querySelector<HTMLElement>('[role="dialog"]')
const builtinCards = (root: ParentNode) => [
  ...root.querySelectorAll<HTMLButtonElement>('.ai-tpl-group-builtin .ai-tpl-card'),
]
const applyButton = (root: ParentNode) =>
  root.querySelector<HTMLButtonElement>('[data-template-apply]')
const chip = (root: ParentNode) => root.querySelector<HTMLButtonElement>('.ai-tpl-chip-main')
const notice = (root: ParentNode) => root.querySelector<HTMLElement>('.ai-tpl-notice')
const applyExistingButton = (root: ParentNode) =>
  root.querySelector<HTMLButtonElement>('[data-template-apply-existing]')

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  clearTemplateCoverCache()
  fake = installSlidesApi()
  Object.defineProperty(window, 'projectApi', { configurable: true, value: undefined })
  Object.defineProperty(window, 'desktop', {
    configurable: true,
    value: { readAttachmentImage: vi.fn(async () => ({ ok: false })) },
  })
})

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  vi.unstubAllGlobals()
})

describe('AI template apply notice and existing-slide apply button', () => {
  it('shows generation guidance on an empty deck without the existing-slides action or deck mutation', async () => {
    const props = panelProps({ deckEmpty: true })
    const root = mount(createElement(AiPanel, props))
    await flush()

    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[2])
    await click(applyButton(modal))

    expect(gallery()).toBeNull()
    expect(chip(root)?.textContent).toBe(TEMPLATES[2]!.name)
    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesOnGenerate'))
    expect(applyExistingButton(root)).toBeNull()
    expect(props.applyDeck).not.toHaveBeenCalled()
    expect(props.applySlide).not.toHaveBeenCalled()
  })

  it('shows existing-slide notice with one-click apply button on a non-empty deck without mutating before click', async () => {
    const props = panelProps({ deckEmpty: false })
    const root = mount(createElement(AiPanel, props))
    await flush()

    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[3])
    await click(applyButton(modal))

    expect(gallery()).toBeNull()
    expect(chip(root)?.textContent).toBe(TEMPLATES[3]!.name)
    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesToNew'))
    const btn = applyExistingButton(root)
    expect(btn).toBeTruthy()
    expect(btn?.textContent).toBe(str('en', 'aiTplApplyToExisting'))
    expect(props.applyDeck).not.toHaveBeenCalled()
    expect(props.applySlide).not.toHaveBeenCalled()
  })

  it('starts an AI run with the apply-existing prompt and clears the notice when clicked', async () => {
    const props = panelProps({ deckEmpty: false })
    const root = mount(createElement(AiPanel, props))
    await flush()

    await click(chip(root))
    const modal = gallery()!
    await click(builtinCards(modal)[1])
    await click(applyButton(modal))

    const btn = applyExistingButton(root)
    expect(btn).toBeTruthy()
    await click(btn)

    expect(notice(root)).toBeNull()
    await vi.waitFor(() => expect(fake.streamRequests).toHaveLength(1))
    const userMessage = fake.streamRequests[0]!.messages.find((m) => m.role === 'user')
    expect(userMessage?.text).toContain(str('en', 'aiTplApplyExistingPrompt'))
    expect(userMessage?.text).toContain('<design-template>')
    // an ordinary run: it opens the history batch that the reply's changes card rolls back
    expect(fake.api.beginHistoryBatch).toHaveBeenCalledTimes(1)
  })

  it('offers the apply action once the deck picked on empty has slides', async () => {
    const props = panelProps({ deckEmpty: true })
    const root = mount(createElement(AiPanel, props))
    await flush()
    await click(chip(root))
    await click(builtinCards(gallery()!)[2])
    await click(applyButton(gallery()!))
    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesOnGenerate'))

    // the user wrote slides by hand; nothing was sent to the AI
    rerender(root, createElement(AiPanel, { ...props, deckEmpty: false }))
    await flush()

    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesToNew'))
    expect(notice(root)?.textContent).not.toContain(str('en', 'aiTplAppliesOnGenerate'))
    expect(applyExistingButton(root)).toBeTruthy()
  })

  it('stops speaking of existing slides once the deck is emptied', async () => {
    const props = panelProps({ deckEmpty: false })
    const root = mount(createElement(AiPanel, props))
    await flush()
    await click(chip(root))
    await click(builtinCards(gallery()!)[2])
    await click(applyButton(gallery()!))
    expect(applyExistingButton(root)).toBeTruthy()

    rerender(root, createElement(AiPanel, { ...props, deckEmpty: true }))
    await flush()

    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesOnGenerate'))
    expect(notice(root)?.textContent).not.toContain(str('en', 'aiTplAppliesToNew'))
    expect(applyExistingButton(root)).toBeNull()
  })

  it('keeps the apply action after a request that failed, and sends it again', async () => {
    const root = mount(createElement(AiPanel, panelProps({ deckEmpty: false })))
    await flush()
    await click(chip(root))
    await click(builtinCards(gallery()!)[1])
    await click(applyButton(gallery()!))

    fake.fails = true
    await click(applyExistingButton(root))
    await vi.waitFor(() => expect(fake.streamRequests).toHaveLength(1))
    await flush()
    expect(root.querySelector('.ai-msg-error')?.textContent).toContain(
      'The request could not be sent.',
    )

    // the slides are as they were: the offer to restyle them is still there
    expect(notice(root)?.textContent).toContain(str('en', 'aiTplAppliesToNew'))
    const again = applyExistingButton(root)
    expect(again).toBeTruthy()
    expect(again?.disabled).toBe(false)

    fake.fails = false
    await click(again)
    await vi.waitFor(() => expect(fake.streamRequests).toHaveLength(2))
    await flush()
    const sent = fake.streamRequests[1]!.messages.filter((m) => m.role === 'user').at(-1)
    expect(sent?.text).toContain(str('en', 'aiTplApplyExistingPrompt'))
    // the request went through: the notice has done its job
    expect(notice(root)).toBeNull()
  })

  it('hides the notice while a request is running', async () => {
    let finish: (() => void) | undefined
    const root = mount(createElement(AiPanel, panelProps({ deckEmpty: false })))
    await flush()
    await click(chip(root))
    await click(builtinCards(gallery()!)[1])
    await click(applyButton(gallery()!))

    const listeners: Array<(chunk: AiStreamChunk) => void> = []
    for (const call of fake.api.onAiStream!.mock.calls) listeners.push(call[0] as never)
    fake.api.aiStream!.mockImplementationOnce(async (req: AiStreamRequest) => {
      fake.streamRequests.push(req)
      finish = () => {
        for (const listener of listeners) {
          listener({ requestId: req.requestId, type: 'delta', text: 'Done.' })
          listener({ requestId: req.requestId, type: 'done', stopReason: 'end_turn' })
        }
      }
    })
    await click(applyExistingButton(root))
    await vi.waitFor(() => expect(fake.streamRequests).toHaveLength(1))
    expect(notice(root)).toBeNull()

    await act(async () => finish!())
    await flush()
    expect(notice(root)).toBeNull()
  })

  it.each([true, false])(
    'clears the notice when the template chip is removed (deckEmpty=%s)',
    async (deckEmpty) => {
      const root = mount(createElement(AiPanel, panelProps({ deckEmpty })))
      await flush()

      await click(chip(root))
      const modal = gallery()!
      await click(builtinCards(modal)[0])
      await click(applyButton(modal))

      expect(notice(root)).toBeTruthy()
      await click(root.querySelector('[aria-label="' + str('en', 'aiTplChipRemove') + '"]'))
      expect(notice(root)).toBeNull()
    },
  )
})
