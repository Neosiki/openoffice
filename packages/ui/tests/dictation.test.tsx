/** @vitest-environment jsdom */
/** Dictation in the shared input box: what is seen, what gets into the text, and when the microphone is closed. */
import React, { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { AiComposer } from '../src/AiComposer'
import type { DictationBridge, DictationEvent, DictationResult } from '../src/dictation/bridge'
import { loudness } from '../src/dictation/microphone'
import { joinWords } from '../src/dictation/use-dictation'
import { DICTATION_STRINGS } from '../src/strings-dictation'

const microphone = vi.hoisted(() => ({
  open: 0,
  give: (_samples: Int16Array) => {},
  lose: () => {},
  refuse: false,
}))
vi.mock('../src/dictation/microphone', async (original) => ({
  ...(await original<typeof import('../src/dictation/microphone')>()),
  openMicrophone: async (onSamples: (samples: Int16Array) => void, onLost: () => void) => {
    if (microphone.refuse) throw new Error('refused')
    microphone.open++
    microphone.give = onSamples
    microphone.lose = onLost
    let isOpen = true
    return {
      close: () => {
        if (isOpen) microphone.open--
        isOpen = false
      },
    }
  },
}))

let container: HTMLDivElement
let root: Root
let tell: (event: DictationEvent) => void
let bridge: { [K in keyof DictationBridge]: ReturnType<typeof vi.fn> }
const onSend = vi.fn()
const onStop = vi.fn()

function Box({
  text = '',
  lang = 'ko',
  busy = false,
}: {
  text?: string
  lang?: 'ko' | 'tr'
  busy?: boolean
}) {
  const [value, setValue] = useState(text)
  return (
    <AiComposer
      {...{ value, busy, lang, onSend, onStop }}
      {...{ placeholder: '', hintIdle: '', hintBusy: '', sendLabel: 'send', stopLabel: 'stop' }}
      iconOnly
      footerEnd={<span />}
      onChange={setValue}
    />
  )
}
const box = () => container.querySelector('textarea')!
const find = (selector: string) => container.querySelector<HTMLElement>(selector)
const button = (label: string) => find(`button[aria-label="${label}"]`)
const press = (target: HTMLElement | null) =>
  act(async () => {
    target!.click()
    await Promise.resolve()
  })
const key = (name: string, more: KeyboardEventInit = {}) =>
  act(async () => {
    box().dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }),
    )
  })
const hear = (event: DictationEvent) => act(async () => tell(event))
const show = (element: React.ReactElement) =>
  act(async () => {
    root.render(element)
    await Promise.resolve()
  })
async function speaking(element = <Box />, at?: number) {
  await show(element)
  if (at !== undefined) box().setSelectionRange(at, at)
  await press(button('말로 적기'))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  Object.assign(microphone, { open: 0, refuse: false })
  onSend.mockClear()
  onStop.mockClear()
  bridge = {
    state: vi.fn(async () => ({ available: true, missingBytes: 0, languages: ['ko', 'en'] })),
    getModel: vi.fn(async () => ({ ok: true })),
    cancelModel: vi.fn(),
    start: vi.fn(async (_language: string, onEvent: typeof tell): Promise<DictationResult> => {
      tell = onEvent
      return { ok: true }
    }),
    sound: vi.fn(),
    finish: vi.fn(),
    drop: vi.fn(),
  }
  Object.assign(window, { aiOfficeDictation: bridge })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  delete (window as { aiOfficeDictation?: unknown }).aiOfficeDictation
})

describe('dictation in the input box', () => {
  it('has no button without a shell or an engine', async () => {
    bridge.state.mockResolvedValue({ available: false, missingBytes: 0, languages: [] })
    await show(<Box />)
    expect(button('말로 적기')).toBeNull()
    delete (window as { aiOfficeDictation?: unknown }).aiOfficeDictation
    await show(<Box key="alone" />)
    expect(button('말로 적기')).toBeNull()
  })

  it('shows the words as they come, and puts them where the cursor was', async () => {
    await speaking(<Box text="앞 뒤" />, 1)
    expect([bridge.start.mock.calls[0]![0], microphone.open]).toEqual(['ko', 1])
    await hear({ kind: 'saying', settled: '표 맨', loose: ' 아래' })
    expect(find('.ai-dictation-words')!.textContent).toBe('앞 표 맨 아래 뒤')
    expect(find('.ai-dictation-loose')!.textContent).toBe(' 아래')
    await hear({ kind: 'saying', settled: '', loose: '표 맨 아래' })
    expect(find('.ai-dictation-words')!.textContent).toBe('앞 표 맨 아래 뒤')
    // the text itself is not touched while somebody speaks
    expect(box().value).toBe('앞 뒤')
    await hear({ kind: 'said', text: '표 맨 아래에' })
    await hear({ kind: 'saying', settled: '', loose: '합계' })
    expect(find('.ai-dictation-words')!.textContent).toBe('앞 표 맨 아래에 합계 뒤')

    await press(button('마치기'))
    expect([microphone.open, bridge.finish.mock.calls.length]).toEqual([0, 1])
    await hear({ kind: 'said', text: '합계 줄을' })
    await hear({ kind: 'ended' })
    expect(box().value).toBe('앞 표 맨 아래에 합계 줄을 뒤')
    expect(find('.ai-dictation-words')).toBeNull()
    expect(onSend).not.toHaveBeenCalled()
  })

  it('says that it listens only when sound comes', async () => {
    await speaking()
    expect(find('[role="status"]')!.textContent).toBe('준비하고 있습니다')
    expect(find('.ai-dictation-wave')).toBeNull()
    await act(async () => microphone.give(new Int16Array(1600)))
    expect(find('[role="status"]')!.textContent).toBe('듣고 있습니다')
    expect(find('.ai-dictation-wave')).not.toBeNull()
    expect(bridge.sound).toHaveBeenCalledTimes(1)
  })

  it('never sends: Enter ends it, and only another Enter sends', async () => {
    await speaking()
    await hear({ kind: 'saying', settled: '줄여', loose: ' 줘' })
    await key('Enter')
    await key('Enter')
    expect(onSend).not.toHaveBeenCalled()
    expect(bridge.finish).toHaveBeenCalledTimes(1)
    await hear({ kind: 'said', text: '줄여 줘' })
    await hear({ kind: 'ended' })
    await key('Enter')
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('ends with Escape and leaves the answer of the AI running', async () => {
    await speaking(<Box busy />)
    await key('Escape')
    expect([bridge.finish.mock.calls.length, onStop.mock.calls.length]).toEqual([1, 0])
  })

  it('gives the box back at once when the person types, with what is seen', async () => {
    await speaking()
    await hear({ kind: 'said', text: '첫 문단을' })
    await hear({ kind: 'saying', settled: '줄여', loose: ' 줘' })
    await key('Shift')
    expect(microphone.open).toBe(1)
    await key('Process')
    expect([box().value, microphone.open]).toEqual(['첫 문단을 줄여 줘', 0])
    // what was still being heard does not come into what the person writes
    await hear({ kind: 'said', text: '줄여 줘요' })
    expect(box().value).toBe('첫 문단을 줄여 줘')
  })

  it('leaves the text as it was when it is discarded', async () => {
    await speaking(<Box text="그대로" />)
    await hear({ kind: 'said', text: '버릴 말' })
    await press(button('지우기'))
    expect([box().value, microphone.open, bridge.drop.mock.calls.length]).toEqual(['그대로', 0, 1])
  })

  it('keeps what was said when the microphone is lost or the engine fails', async () => {
    await speaking()
    await hear({ kind: 'said', text: '여기까지' })
    await act(async () => microphone.lose())
    expect(bridge.finish).toHaveBeenCalledTimes(1)
    await hear({ kind: 'ended', reason: 'failed' })
    expect(box().value).toBe('여기까지')
    expect(find('[role="alert"]')!.textContent).toContain('말로 적기가 멈췄습니다')
  })

  it('closes the microphone when nobody can see it any more', async () => {
    await speaking()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    expect([microphone.open, bridge.finish.mock.calls.length]).toEqual([0, 1])
    vi.restoreAllMocks()
  })

  it('closes the microphone after a minute without a word', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    await speaking()
    now.mockReturnValue(60_000)
    await act(async () => microphone.give(new Int16Array(1600)))
    expect(microphone.open).toBe(1)
    now.mockReturnValue(62_000)
    await act(async () => microphone.give(new Int16Array(1600)))
    expect(microphone.open).toBe(0)
    now.mockRestore()
  })

  it('closes the microphone with the panel', async () => {
    await speaking()
    act(() => root.unmount())
    expect([microphone.open, bridge.drop.mock.calls.length]).toEqual([0, 1])
    root = createRoot(container)
  })

  it('says why the microphone cannot be used, and does not hold it', async () => {
    microphone.refuse = true
    await speaking()
    expect(find('[role="alert"]')!.textContent).toContain('마이크를 쓸 수 없습니다')
    expect(bridge.drop).toHaveBeenCalled()
    expect(find('.ai-dictation-words')).toBeNull()
  })

  it('asks before it fetches the model, and does not open the microphone by itself after that', async () => {
    bridge.state.mockResolvedValue({
      available: true,
      missingBytes: 385_788_960,
      languages: ['ko'],
    })
    await speaking()
    expect(bridge.start).not.toHaveBeenCalled()
    expect(find('.ai-dictation-notice')!.textContent).toContain('386 MB')
    bridge.state.mockResolvedValue({ available: true, missingBytes: 0, languages: ['ko'] })
    await press(find('.ai-dictation-link.primary'))
    expect(find('.ai-dictation-notice')!.textContent).toContain('다 받았습니다')
    expect([bridge.start.mock.calls.length, microphone.open]).toEqual([0, 0])
  })

  it('asks which language is spoken where the model does not know the one of the app', async () => {
    await show(<Box lang="tr" />)
    await press(button('Dikte'))
    expect(bridge.start).not.toHaveBeenCalled()
    const list = find('.ai-dictation-notice select') as HTMLSelectElement
    await act(async () => {
      list.value = 'en'
      list.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await press(button('Dikte'))
    expect(bridge.start.mock.calls[0]![0]).toBe('en')
  })
})

describe('the parts of dictation', () => {
  it('puts a space between words, and none where the script has none', () => {
    expect(joinWords('첫 문단', '줄여 줘')).toBe('첫 문단 줄여 줘')
    expect(joinWords('끝.', '다음')).toBe('끝. 다음')
    expect(joinWords('말 ', '글')).toBe('말 글')
    expect(joinWords('(', '글')).toBe('(글')
    expect(joinWords('表の', '下に')).toBe('表の下に')
    expect(joinWords('줄', ', 칸')).toBe('줄, 칸')
  })

  it('shows quiet speech and no silence', () => {
    const tone = (loud: number) =>
      Int16Array.from({ length: 1600 }, (_, i) => (i % 2 ? loud : -loud))
    expect(loudness(tone(0))).toBe(0)
    expect(loudness(tone(400))).toBeGreaterThan(0.3)
    expect(loudness(tone(12_000))).toBeGreaterThan(0.9)
  })

  it('has every word in every language', () => {
    const keys = Object.keys(DICTATION_STRINGS.zh)
    for (const lang of LANGS) expect(Object.keys(DICTATION_STRINGS[lang])).toEqual(keys)
  })
})
