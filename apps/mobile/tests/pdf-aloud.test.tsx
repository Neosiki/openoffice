// Reading an open PDF aloud (features/aloud): which sentences go to the phone and in what order over
// the pages, the bar, a tap on a sentence, and what the person is told. The phone is a stand-in.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPEECH_EVENT, type SpeechPiece, type SpeechSignal } from '@genoffice/mobile-bridge/speech'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { takeSoundTurn } from '../src/renderer/editors/pdf/edit/soundTurn'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { ALOUD_KEY, loadAloudPrefs } from '../src/renderer/editors/pdf/features/aloud/aloudPrefs'
import { AloudReader } from '../src/renderer/editors/pdf/features/aloud/aloudReader'
import { aloudSentences } from '../src/renderer/editors/pdf/features/aloud/sentences'
import { useReadAloud } from '../src/renderer/editors/pdf/features/aloud/useReadAloud'
import { NO_TAPE_LIFTED } from '../src/renderer/editors/pdf/features/ink/tape/tapeModel'
import type { TapeCover } from '../src/renderer/editors/pdf/features/ink/tape/useTapeCover'
import type { FlowPage, FlowText } from '../src/renderer/editors/pdf/flow'
import type { PdfPageOverlayContext, PdfWorkspaceContext } from '../src/renderer/editors/pdf/view'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const ko = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

/** A text of one line across the page, 100 units wide and 10 high, `row` lines from the top. */
const text = (words: string, row = 0): FlowText => ({
  text: words,
  lines: [
    {
      start: 0,
      end: words.length,
      box: [0, 90 - row * 10, 100, 100 - row * 10],
      axis: 'x',
      stops: Array.from({ length: words.length + 1 }, (_, i) => (i * 100) / words.length),
    },
  ],
})
const page = (pageIndex: number, ...texts: string[]): FlowPage => ({
  pageIndex,
  status: texts.length > 0 ? 'text' : 'scanned',
  lang: 'ko',
  blocks: texts.map((words, row) => ({ kind: 'paragraph', ...text(words, row) })),
})
const BOOK = [
  page(0, '첫째다. 둘째다.', '셋째다.'),
  page(1),
  page(2, '넷째다.', '다섯째다.'),
  page(3, '여섯째다.'),
]

const VOICES = [
  { id: 'ko-1', name: 'ko-kr-x-ism-local', lang: 'ko-KR', quality: 300, preferred: true },
  { id: 'ko-2', name: '유나', lang: 'ko-KR', quality: 200, preferred: false },
  { id: 'en-1', name: 'Ann', lang: 'en-US', quality: 300, preferred: true },
]

/** The native side: takes pieces, and tells what a test lets happen. */
class Phone {
  voices: typeof VOICES = VOICES
  /** The engine is waking up: the voices are told after this. */
  waking: Promise<void> | null = null
  run = 0
  queue: SpeechPiece[] = []
  given: SpeechPiece[] = []
  readonly client = {
    getAppPrefs: async () => ({}),
    transport: {
      invoke: async (command: string, args: Record<string, unknown> = {}) => {
        if (command === 'mobile_speech_voices') {
          await this.waking
          return { engine: { id: 'e', name: 'E' }, voices: this.voices, maxText: 500 }
        }
        if (command === 'mobile_speech_stop') this.queue = []
        if (command === 'mobile_speech_speak') {
          if ((args.run as number) > this.run) this.queue = []
          this.run = args.run as number
          this.queue.push(...(args.pieces as SpeechPiece[]))
          this.given.push(...(args.pieces as SpeechPiece[]))
        }
        return null
      },
      listen: async () => () => {},
    },
  } as unknown as MobileClient
  tell(signal: { type: SpeechSignal['type'] } & Record<string, unknown>) {
    window.dispatchEvent(new CustomEvent(SPEECH_EVENT, { detail: { run: this.run, ...signal } }))
  }
  /** Reads the next piece to its end. */
  async read() {
    const piece = this.queue.shift()
    if (!piece) throw new Error('nothing to read')
    this.tell({ type: 'start', n: piece.n })
    await settle()
    this.tell({ type: 'done', n: piece.n })
    await settle()
    return piece.text
  }
  /** Begins the next piece. */
  async begin() {
    this.tell({ type: 'start', n: this.queue[0]!.n })
    await settle()
  }
  /** What it says next. */
  now = () => this.queue[0]?.text
}
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 5)))

let phone: Phone
beforeEach(() => {
  phone = new Phone()
  window.localStorage.clear()
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  setSharedPdfEngine(null)
})

describe('the sentences of a page', () => {
  it('are those of its texts in order, cells too, footnotes not', () => {
    const cell = (words: string, col: number) =>
      ({ ...text(words), col, colSpan: 1, rowSpan: 1, box: [0, 0, 1, 1] }) as never
    const found = aloudSentences(
      {
        pageIndex: 4,
        status: 'text',
        lang: 'ko',
        blocks: [
          { kind: 'heading', level: 1, ...text('물의 순환') },
          { kind: 'paragraph', ...text('비가 온다. 강이 흐른다.') },
          {
            kind: 'table',
            box: [0, 0, 1, 1],
            colCount: 2,
            rows: [[cell('길', 0), cell('시간', 1)]],
          },
          { kind: 'paragraph', role: 'note', marker: '1', ...text('각주다.') },
        ],
      },
      'en',
    )
    expect(found.map((s) => s.text)).toEqual([
      '물의 순환',
      '비가 온다.',
      '강이 흐른다.',
      '길',
      '시간',
    ])
    expect(found[2]).toMatchObject({ pageIndex: 4, block: '1', start: 7, end: 14, lang: 'ko' })
    expect(new Set(found.map((s) => s.id)).size).toBe(5)
  })
})

describe('going through a document', () => {
  const start = async (from = 0, choose?: () => number) => {
    const asked: number[] = []
    const reader = new AloudReader({
      client: phone.client,
      flow: {
        page: async (index) => {
          asked.push(index)
          return BOOK[index]!
        },
      },
      pageCount: BOOK.length,
      lang: 'ko',
      prefs: { rate: 1, voices: {} },
    })
    const reads = await reader.start(from, choose)
    await settle()
    return { reader, asked, reads, sentence: () => reader.getState().sentence?.text }
  }

  it('reads on over the pages, past one without text, to the end', async () => {
    const { reader, sentence } = await start()
    const said: string[] = []
    while (phone.queue.length > 0) said.push(await phone.read())
    expect(said).toEqual(['첫째다.', '둘째다.', '셋째다.', '넷째다.', '다섯째다.', '여섯째다.'])
    expect(reader.getState()).toMatchObject({ phase: 'ended', reason: null })
    // once more from the last one
    reader.toggle()
    await settle()
    expect(phone.now()).toBe('여섯째다.')
    expect(sentence()).toBe('여섯째다.')
    reader.dispose()
  })

  it('goes a sentence on and back, over the edge of a page as well', async () => {
    const { reader, sentence } = await start(2)
    await reader.previous()
    await settle()
    expect(sentence()).toBe('셋째다.')
    expect(phone.now()).toBe('셋째다.')
    await reader.next()
    await reader.next()
    await settle()
    expect(phone.now()).toBe('다섯째다.')
    await reader.previous()
    await reader.previous()
    await reader.previous()
    await reader.previous()
    await reader.previous()
    await settle()
    // the first one stays the first
    expect(phone.now()).toBe('첫째다.')
    reader.dispose()
  })

  it('begins where it is told, also on a page it does not know yet', async () => {
    const { reader } = await start(0, () => 2)
    expect(phone.now()).toBe('셋째다.')
    await reader.readFrom(aloudSentences(BOOK[3]!, 'ko')[0]!)
    await settle()
    expect(phone.now()).toBe('여섯째다.')
    reader.dispose()
  })

  it('pauses, goes on with another speed, and stops with the app in the background until it is back', async () => {
    const { reader } = await start()
    reader.toggle()
    await settle()
    expect(reader.getState()).toMatchObject({ phase: 'paused', reason: 'paused' })
    reader.setPrefs({ rate: 1.5, voices: { ko: 'ko-2' } })
    reader.toggle()
    await settle()
    expect(phone.queue[0]).toMatchObject({ text: '첫째다.', rate: 1.5, voice: 'ko-2' })
    phone.tell({ type: 'halt', why: 'background' })
    phone.queue = []
    await settle()
    expect(reader.getState()).toMatchObject({ phase: 'paused', reason: 'background' })
    document.dispatchEvent(new Event('visibilitychange'))
    await act(() => new Promise((r) => setTimeout(r, 330)))
    expect(reader.getState().phase).toBe('speaking')
    expect(phone.now()).toBe('첫째다.')
    // one the person made stays
    reader.toggle()
    document.dispatchEvent(new Event('visibilitychange'))
    await act(() => new Promise((r) => setTimeout(r, 330)))
    expect(reader.getState().phase).toBe('paused')
    reader.dispose()
  })

  /** A reader whose pages take as long as `slow` says. */
  const slowly = (book: readonly FlowPage[], slow: (index: number) => number) =>
    new AloudReader({
      client: phone.client,
      flow: {
        page: async (index) => {
          await new Promise((r) => setTimeout(r, slow(index)))
          return book[index]!
        },
      },
      pageCount: book.length,
      lang: 'ko',
      prefs: { rate: 1, voices: {} },
    })
  const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))

  it('ends after the last sentence although empty pages are still being read', async () => {
    const reader = slowly([page(0, '하나다.'), page(1), page(2)], (index) => (index > 0 ? 60 : 0))
    await reader.start(0)
    await settle()
    expect(await phone.read()).toBe('하나다.')
    expect(reader.getState().phase).toBe('waiting')
    await wait(200)
    expect(reader.getState()).toMatchObject({ phase: 'ended', reason: null })
    reader.dispose()
  })

  it('goes on where it went while a page of the place before was on its way', async () => {
    const book = ['하나다.', '둘이다.', '셋이다.', '넷이다.'].map((words, i) => page(i, words))
    const reader = slowly(book, (index) => (index === 1 ? 200 : 0))
    await reader.start(0)
    await settle()
    await reader.start(2)
    await settle()
    expect(await phone.read()).toBe('셋이다.')
    await wait(30)
    expect(phone.now()).toBe('넷이다.')
    await wait(250)
    // what came late belongs to nothing any more
    expect(phone.queue.map((piece) => piece.text)).toEqual(['넷이다.'])
    reader.dispose()
  })

  it('says every sentence once, also when the button asks for the page that is on its way', async () => {
    const reader = slowly([page(0, '하나다.'), page(1, '둘이다.', '셋이다.')], (i) => i * 40)
    await reader.start(0)
    await settle()
    const next = reader.next()
    await wait(80)
    await next
    await settle()
    expect(phone.queue.map((piece) => piece.text)).toEqual(['둘이다.', '셋이다.'])
    reader.dispose()
  })

  it('stays silent when it is paused while it waits for a page, and goes on with it after', async () => {
    const reader = slowly([page(0, '하나다.'), page(1, '둘이다.')], (i) => i * 60)
    await reader.start(0)
    await settle()
    await phone.read()
    expect(reader.getState().phase).toBe('waiting')
    reader.toggle()
    expect(reader.getState()).toMatchObject({ phase: 'paused', reason: 'paused' })
    await wait(100)
    expect(reader.getState().phase).toBe('paused')
    expect(phone.queue).toEqual([])
    reader.toggle()
    await settle()
    expect(phone.now()).toBe('둘이다.')
    reader.dispose()
  })

  it('takes no step before the first page is there', async () => {
    const reader = slowly([page(0, '하나다.', '둘이다.')], () => 50)
    const started = reader.start(0)
    await reader.next()
    await reader.previous()
    expect(reader.getState()).toMatchObject({ phase: 'waiting', sentence: null })
    await wait(80)
    await started
    await settle()
    expect(phone.now()).toBe('하나다.')
    reader.dispose()
  })

  describe('with sentences that are covered', () => {
    const covered = new Set<string>()
    beforeEach(() => covered.clear())
    const over = (book: readonly FlowPage[]) =>
      new AloudReader({
        client: phone.client,
        flow: { page: async (index) => book[index]! },
        pageCount: book.length,
        lang: 'ko',
        prefs: { rate: 1, voices: {} },
        // the first word of a covered pair, or nothing
        say: ({ text }) =>
          covered.has(text) ? (text.includes(' ') ? `${text.split(' ')[0]} .` : ' .') : text,
      })
    const rest = async () => {
      const said: string[] = []
      while (phone.queue.length > 0) said.push(await phone.read())
      return said
    }

    it('skips them, a whole page of them too, and says the rest of one covered in part', async () => {
      const reader = over([page(0, '하나다.', '둘이다.'), page(1, '셋이다.'), page(2, '넷 다섯.')])
      for (const words of ['하나다.', '셋이다.', '넷 다섯.']) covered.add(words)
      await reader.start(0)
      await settle()
      expect(reader.getState().sentence?.text).toBe('둘이다.')
      expect(await rest()).toEqual(['둘이다.', '넷 .'])
      expect(reader.getState().phase).toBe('ended')
      // back over the covered page, and not into the covered beginning
      await reader.previous()
      await settle()
      expect(phone.now()).toBe('둘이다.')
      await reader.previous()
      await settle()
      expect(phone.now()).toBe('둘이다.')
      reader.dispose()
    })

    it('ends when nothing else is left, and begins again with the last one it can say', async () => {
      const reader = over([page(0, '하나다.', '둘이다.'), page(1, '셋이다.')])
      covered.add('둘이다.').add('셋이다.')
      await reader.start(0)
      await settle()
      expect(await rest()).toEqual(['하나다.'])
      expect(reader.getState().phase).toBe('ended')
      reader.toggle()
      await settle()
      expect(phone.now()).toBe('하나다.')
      covered.add('하나다.')
      reader.coverChanged()
      await settle()
      expect(phone.queue).toEqual([])
      expect(reader.getState().phase).toBe('ended')
      reader.dispose()
    })

    it('takes back what the voice has when more is covered or laid open', async () => {
      const reader = over([page(0, '하나다.', '둘이다.', '셋이다.')])
      covered.add('둘이다.')
      await reader.start(0)
      await settle()
      await phone.begin()
      covered.clear()
      reader.coverChanged()
      await settle()
      expect(phone.queue.map(({ text }) => text)).toEqual(['하나다.', '둘이다.', '셋이다.'])
      // paused, it stays silent, and does not say the covered one after
      reader.toggle()
      await settle()
      covered.add('하나다.').add('둘이다.')
      reader.coverChanged()
      await settle()
      expect(reader.getState().phase).toBe('paused')
      expect(phone.queue).toEqual([])
      reader.toggle()
      await settle()
      expect(phone.queue.map(({ text }) => text)).toEqual(['셋이다.'])
      // nothing it has is changed: it is not disturbed
      const { run } = phone
      covered.delete('하나다.')
      reader.coverChanged()
      await settle()
      expect(phone.run).toBe(run)
      reader.dispose()
    })
  })

  it('says when there is nothing to read', async () => {
    const reader = new AloudReader({
      client: phone.client,
      flow: { page: async (index) => page(index) },
      pageCount: 3,
      lang: 'ko',
      prefs: { rate: 1, voices: {} },
    })
    expect(await reader.start(0)).toBe(false)
    expect(phone.given).toEqual([])
    reader.dispose()
  })
})

describe('on the screen', () => {
  let root: Root
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  const tap = (el: Element | null) => act(async () => void (el as HTMLElement).click())
  const toasts: string[] = []
  const viewer = { scrollToPage: vi.fn(), scrollToPageRect: vi.fn() }
  const noText = vi.fn()
  let mode: 'view' | 'edit' = 'view'
  /** The pages stand beside each other. */
  let beside = false
  let draw: () => Promise<void>
  let tape: TapeCover | null = null

  async function show(book: readonly FlowPage[] = BOOK) {
    toasts.length = 0
    mode = 'view'
    vi.clearAllMocks()
    setSharedPdfEngine({
      flowOpen: async () => ({ pageCount: book.length }),
      flowPage: async (_id: number, index: number) => book[index]!,
      flowClose: async () => {},
      dispose: () => {},
    } as unknown as PdfEngine)
    const model = { pages: book.map(() => ({})), originalBytes: new Uint8Array(1) }
    const host = {
      client: phone.client,
      showToast: (input: string | { message: string }) =>
        toasts.push(typeof input === 'string' ? input : input.message),
    } as unknown as EditorHost
    const geom = { pw: 100, ph: 100, rot: 0, x0: 0, y0: 0, userUnit: 1 }
    function Screen() {
      const ctx = {
        model: model as unknown as PdfOpenedDocument,
        mode,
        currentPage: 0,
        lang: 'ko',
        t: ko,
        viewer,
      }
      const chrome = useReadAloud(host, ctx as unknown as PdfWorkspaceContext, noText, tape)
      const at = { geom, scale: 1, width: 100, height: 100, rendered: true }
      return (
        <>
          <button data-testid="editor-more-btn" />
          {chrome.moreItems.map((item) => (
            <button
              key={item.id}
              data-testid={item.id}
              data-section={item.section}
              onClick={item.onPress}
            />
          ))}
          {/* the reference pane, wherever it stands */}
          <div className="m-pdf-scroll" data-testid="side-pane">
            <div data-page={0} />
          </div>
          <div className="m-pdf-scroll" data-main="true">
            {[0, 1, 2].map((i) => (
              <div key={i} data-page={i}>
                {chrome.renderPageOverlay?.({ ...at, pageIndex: i } as PdfPageOverlayContext)}
              </div>
            ))}
          </div>
          {chrome.bottomBar}
        </>
      )
    }
    // the pages stand under one another, 100 high, in a view of 150
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const index = (this as HTMLElement).dataset.page
      const step = index === undefined ? 0 : Number(index) * 100
      const top = beside ? 0 : step
      const left = beside ? step : 0
      const height = index === undefined ? 150 : 100
      return {
        left,
        top,
        right: left + 100,
        bottom: top + height,
        width: 100,
        height,
        x: 0,
        y: top,
      } as DOMRect
    })
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    draw = async () => {
      await act(async () =>
        root.render(
          <MobileLocaleProvider lang="ko">
            <BackStackProvider>
              <Screen />
            </BackStackProvider>
          </MobileLocaleProvider>,
        ),
      )
      await settle()
    }
    await draw()
    expect(q('pdfAloud')!.dataset.section).toBe('read')
    await tap(q('pdfAloud'))
    await settle()
  }
  afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
    tape = null
  })

  it('marks the sentence, keeps it in view, and stops following a hand on the pages', async () => {
    await show()
    expect(q('pdfAloud')).toBeNull()
    expect(q('pdf-aloud-bar')).not.toBeNull()
    const marks = () => [...document.querySelectorAll<HTMLElement>('[data-testid="pdf-spoken"]')]
    expect(marks()).toHaveLength(1)
    expect(marks()[0]!.closest<HTMLElement>('[data-page]')!.dataset.page).toBe('0')
    expect(parseFloat(marks()[0]!.style.width)).toBeLessThan(60)
    expect(viewer.scrollToPageRect).not.toHaveBeenCalled()
    // the fourth one is on the third page, under the view
    for (let i = 0; i < 3; i++) await tap(q('pdf-aloud-next'))
    await settle()
    expect(viewer.scrollToPageRect).toHaveBeenLastCalledWith(2, [0, 90, 100, 100])
    // moved by hand: the next sentence does not pull the pages back
    viewer.scrollToPageRect.mockClear()
    act(
      () =>
        void document
          .querySelector('.m-pdf-scroll[data-main]')!
          .dispatchEvent(new Event('wheel', { bubbles: true })),
    )
    await phone.read()
    await phone.begin()
    expect(marks()[0]!.style.top).toBe('10px')
    expect(viewer.scrollToPageRect).not.toHaveBeenCalled()
    await tap(q('pdf-aloud-previous'))
    await settle()
    expect(viewer.scrollToPageRect).toHaveBeenLastCalledWith(2, [0, 90, 100, 100])
  })

  it('follows to a page that is beside the one in view', async () => {
    beside = true
    try {
      await show()
      expect(viewer.scrollToPageRect).not.toHaveBeenCalled()
      for (let i = 0; i < 3; i++) await tap(q('pdf-aloud-next'))
      await settle()
      expect(viewer.scrollToPageRect).toHaveBeenLastCalledWith(2, [0, 90, 100, 100])
    } finally {
      beside = false
    }
  })

  it('reads from the sentence that is tapped, not from one that is held', async () => {
    await show()
    const target = document.querySelector('[data-main] [data-page="0"]')!
    const press = (heldMs: number) => {
      const down = new Event('pointerdown', { bubbles: true })
      const click = new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 15 })
      Object.defineProperty(down, 'timeStamp', { value: 1000 })
      Object.defineProperty(click, 'timeStamp', { value: 1000 + heldMs })
      return act(async () => {
        target.dispatchEvent(down)
        target.dispatchEvent(click)
      })
    }
    await press(900)
    await settle()
    expect(phone.now()).toBe('첫째다.')
    await press(80)
    await settle()
    expect(phone.now()).toBe('셋째다.')
  })

  it('keeps the speed and the voice for the next time', async () => {
    await show()
    await tap(q('pdf-aloud-rate'))
    const rates = [...q('pdf-aloud-rates')!.querySelectorAll('[role="radio"]')]
    expect(rates.map((r) => r.textContent)).toEqual(['0.8배', '1배', '1.2배', '1.5배', '2배'])
    await tap(rates[2]!)
    expect(q('pdf-aloud-rate')!.textContent).toBe('1.2배')
    await tap(q('pdf-aloud-voice'))
    await settle()
    const voices = [...q('pdf-aloud-voices')!.querySelectorAll('[role="radio"]')]
    // the technical name of a phone says nothing, and an English voice reads no Korean
    expect(voices.map((v) => v.textContent)).toEqual(['한국어 음성 1', '유나'])
    expect(voices[0]!.getAttribute('aria-checked')).toBe('true')
    await tap(voices[1]!)
    await settle()
    expect(phone.queue[0]).toMatchObject({ rate: 1.2, voice: 'ko-2' })
    expect(loadAloudPrefs()).toEqual({ rate: 1.2, voices: { ko: 'ko-2' } })
    window.localStorage.setItem(ALOUD_KEY, '{"rate":7,"voices":{"ko":3}}')
    expect(loadAloudPrefs()).toEqual({ rate: 1, voices: {} })
  })

  it('says that it waits for the voices, but not when they come at once', async () => {
    await show()
    const passed = () => act(() => new Promise<void>((r) => setTimeout(r, 350)))
    await tap(q('pdf-aloud-voice'))
    expect(q('pdf-aloud-voices-wait')).toBeNull()
    await passed()
    expect(q('pdf-aloud-voices-wait')).toBeNull()
    expect(q('pdf-aloud-voices')!.querySelectorAll('[role="radio"]')).toHaveLength(2)
    await tap(q('pdf-aloud-voices')!.querySelector(`[aria-label="${ko('pdfToolsClose')}"]`))
    expect(q('pdf-aloud-voices')).toBeNull()

    let awake = () => {}
    phone.waking = new Promise((done) => (awake = done))
    await tap(q('pdf-aloud-voice'))
    await settle()
    expect(q('pdf-aloud-voices-wait')).toBeNull()
    await passed()
    expect(q('pdf-aloud-voices-wait')!.textContent).toBe(ko('pdfViewLoading'))
    expect(q('pdf-aloud-voices')!.textContent).not.toContain(
      ko('pdfAloudNoVoice', { language: '한국어' }),
    )
    awake()
    await settle()
    expect(q('pdf-aloud-voices-wait')).toBeNull()
    expect(q('pdf-aloud-voices')!.querySelectorAll('[role="radio"]')).toHaveLength(2)
  })

  it('says what to do without a voice, and nothing of a pause that shows on the button', async () => {
    phone.voices = VOICES.slice(2)
    await show()
    expect(toasts).toEqual([ko('pdfAloudNoVoice', { language: '한국어' })])
    expect(q('pdf-aloud-play')!.getAttribute('aria-label')).toBe(ko('pdfAloudPlay'))
    // one was installed meanwhile
    phone.voices = VOICES
    await tap(q('pdf-aloud-play'))
    await settle()
    expect(phone.now()).toBe('첫째다.')
    act(() => phone.tell({ type: 'halt', why: 'unplugged' }))
    await settle()
    expect(q('pdf-aloud-play')!.getAttribute('aria-label')).toBe(ko('pdfAloudPlay'))
    expect(toasts).toHaveLength(1)
  })

  it('ends with editing and with its own button, and falls silent', async () => {
    await show()
    mode = 'edit'
    await draw()
    expect(q('pdf-aloud-bar')).toBeNull()
    expect(phone.queue).toEqual([])
    expect(q('pdfAloud')).toBeNull()
    mode = 'view'
    await draw()
    expect(q('pdf-aloud-bar')).toBeNull()
    await tap(q('pdfAloud'))
    await settle()
    expect(phone.now()).toBe('첫째다.')
    await tap(q('pdf-aloud-close'))
    expect(q('pdf-aloud-bar')).toBeNull()
    expect(phone.queue).toEqual([])
    expect(document.querySelector('[data-testid="pdf-spoken"]')).toBeNull()
  })

  it('does not say what is under tape, waits until that is known, and says it once it is lifted', async () => {
    const points = [0, 90, 44, 90, 44, 100, 0, 100]
    const strip = { key: 's', pageIndex: 0, kind: 'tape', points, color: [1, 0, 0] }
    let read = () => {}
    const known = {
      strips: new Map([[0, [strip]]]),
      lifted: NO_TAPE_LIFTED,
      toggle: () => {},
      inFile: new Map(),
      unread: false,
      whenRead: () => Promise.resolve(),
    } as unknown as TapeCover
    tape = {
      ...known,
      strips: new Map(),
      unread: true,
      whenRead: () => new Promise((resolve) => (read = resolve)),
    }
    await show()
    expect(phone.given).toEqual([])
    tape = known
    await draw()
    read()
    await settle()
    expect(phone.given.map(({ text }) => text)).toEqual(['둘째다.', '셋째다.', '넷째다.'])
    tape = { ...known, lifted: { all: true, but: new Set() } }
    await draw()
    await tap(q('pdf-aloud-previous'))
    await settle()
    expect(phone.now()).toBe('첫째다.')
  })

  it('ends with Back before the document is left, and gives the focus back to where it began', async () => {
    await show()
    q('pdf-aloud-next')!.focus()
    await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle()
    expect(q('pdf-aloud-bar')).toBeNull()
    expect(phone.queue).toEqual([])
    expect(document.activeElement).toBe(q('editor-more-btn'))
    await tap(q('pdfAloud'))
    await settle()
    q('pdf-aloud-close')!.focus()
    await tap(q('pdf-aloud-close'))
    expect(document.activeElement).toBe(q('editor-more-btn'))
    // editing takes the focus where it goes itself
    await tap(q('pdfAloud'))
    await settle()
    q('pdf-aloud-next')!.focus()
    mode = 'edit'
    await draw()
    expect(document.activeElement).not.toBe(q('editor-more-btn'))
  })

  it('makes room for another bar under the pages', async () => {
    await show()
    act(() => void takeSoundTurn(() => {}))
    expect(q('pdf-aloud-bar')).toBeNull()
    expect(phone.queue).toEqual([])
  })

  it('offers to recognize a document of scans', async () => {
    await show([page(0), page(1), page(2)])
    expect(toasts).toEqual([ko('pdfAloudNoText')])
    expect(noText).toHaveBeenCalled()
    expect(q('pdf-aloud-bar')).toBeNull()
  })
})
