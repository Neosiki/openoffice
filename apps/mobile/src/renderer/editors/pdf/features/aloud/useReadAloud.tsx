// Joins reading aloud to the PDF Workspace: its row in [⋯], the bar, the mark on the sentence, and
// the pages that go along with it.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { SpeechPause } from '@genoffice/mobile-bridge/speech'
import { pdfRectToCss } from '../../../../../../../pdf/src/renderer/annotations'
import { iconPx } from '../../../../ds'
import { useKeepScreenOn } from '../../../../home/keepScreenOn'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import { useBackLayer } from '../../../../shell/backStack'
import type { EditorHost } from '../../../editorKind'
import { takeSoundTurn } from '../../edit/soundTurn'
import {
  coveredSpans,
  flowTexts,
  openDocumentFlow,
  uncoveredText,
  type DocumentFlow,
  type FlowBox,
} from '../../flow'
import type { PdfPageOverlayContext, PdfWorkspaceContext } from '../../view'
import { stripRect } from '../ink/tape/TapeStrips'
import { isLifted, tapeKey } from '../ink/tape/tapeModel'
import type { TapeCover } from '../ink/tape/useTapeCover'
import { AloudBar, languageName } from './AloudBar'
import { loadAloudPrefs, saveAloudPrefs, type AloudPrefs } from './aloudPrefs'
import { AloudReader } from './aloudReader'
import { IconAloud } from './icons'
import { AloudPlaces, sentenceBoxes, type DrawnPage } from './places'
import { aloudSentences, type AloudSentence } from './sentences'

const OPENER = '[data-testid="editor-more-btn"]'

/** A press longer than this picks text and is not a tap. */
const TAP_MS = 400

/** What the person has to know of; the other pauses show on the button alone. */
const PAUSE_KEYS: Partial<Record<SpeechPause, MobileStringKey>> = {
  'no-voice': 'pdfAloudNoVoice',
  'no-engine': 'pdfAloudNoEngine',
  recording: 'pdfAloudRecording',
  failed: 'pdfAloudFailed',
}

interface Session {
  readonly reader: AloudReader
  readonly flow: DocumentFlow
  readonly places: AloudPlaces
  readonly drawn: Map<number, DrawnPage>
}

/** What is said of a sentence: not what lies under a strip of tape. */
function openWords(flow: DocumentFlow, tape: TapeCover | null, sentence: AloudSentence): string {
  const strips = tape?.strips.get(sentence.pageIndex)
  const page = strips && flow.peek(sentence.pageIndex)
  if (!page) return sentence.text
  const cover = strips.map((strip) => {
    const key = tapeKey(strip)
    return { key, box: [...stripRect(strip)] as FlowBox, up: isLifted(tape!.lifted, key) }
  })
  const { block, start, end } = sentence
  const text = flowTexts(page).find(({ key }) => key === block)?.source.text
  const spans = coveredSpans(page, cover).get(block)
  return text === undefined || !spans ? sentence.text : uncoveredText(text, start, end, spans)
}

/** The sentence being read, over its page. */
function SpokenMark({ session, page }: { session: Session; page: PdfPageOverlayContext }) {
  const { reader, flow, drawn } = session
  const { sentence } = useSyncExternalStore(reader.subscribe, reader.getState)
  const { pageIndex, geom, scale } = page
  useEffect(() => {
    drawn.set(pageIndex, { geom, scale })
    return () => void drawn.delete(pageIndex)
  }, [drawn, pageIndex, geom, scale])
  if (sentence?.pageIndex !== pageIndex) return null
  return sentenceBoxes(flow.peek(pageIndex), sentence).map((box, i) => (
    <div
      key={i}
      className="m-pdf-spoken"
      style={pdfRectToCss(geom, box, scale)}
      data-testid="pdf-spoken"
    />
  ))
}

export interface ReadAloudChrome {
  readonly moreItems: readonly EditorQuickActionItem[]
  readonly bottomBar?: ReactNode
  readonly renderPageOverlay?: (page: PdfPageOverlayContext) => ReactNode
  /** For the text without the pages. */
  readonly spoken: AloudSentence | null
}

const NO_SUBSCRIPTION = () => () => {}

export function useReadAloud(
  host: EditorHost,
  ctx: PdfWorkspaceContext,
  /** There was nothing to read: scanned pages can be recognized. */
  onNoText: () => void,
  tape: TapeCover | null = null,
): ReadAloudChrome {
  const { model, mode, lang, t } = ctx
  const [session, setSession] = useState<Session | null>(null)
  const [prefs, setPrefs] = useState<AloudPrefs>(loadAloudPrefs)
  const latest = useRef(ctx)
  latest.current = ctx
  const cover = useRef(tape)
  cover.current = tape
  const state = useSyncExternalStore(
    session?.reader.subscribe ?? NO_SUBSCRIPTION,
    () => session?.reader.getState() ?? null,
  )
  useKeepScreenOn(host.client, state?.phase === 'speaking' || state?.phase === 'waiting')

  const close = useCallback(() => setSession(null), [])
  /** By the person: the focus goes back to [⋯], where reading was begun. */
  const leave = useCallback(() => {
    document.querySelector<HTMLElement>(OPENER)?.focus()
    close()
  }, [close])
  // Back ends the reading, and leaves the document when pressed again
  useBackLayer(session !== null && mode === 'view', leave)
  // another document, a save of this one, or editing: what is read is not on the screen any more
  useEffect(() => close, [model, close])
  useEffect(() => {
    if (mode === 'edit') close()
  }, [mode, close])
  useEffect(() => {
    if (!session) return
    const giveUp = takeSoundTurn(close)
    return () => {
      giveUp()
      session.reader.dispose()
      session.flow.release()
    }
  }, [session, close])

  const open = useCallback(() => {
    const flow = openDocumentFlow(model)
    const drawn = new Map<number, DrawnPage>()
    const places = new AloudPlaces((i) => flow.peek(i), drawn)
    const reader = new AloudReader({
      client: host.client,
      flow: {
        // what is hidden has to be known before a word is said
        page: async (index) => {
          if (cover.current?.unread) await cover.current.whenRead()
          return flow.page(index)
        },
      },
      say: (sentence) => openWords(flow, cover.current, sentence),
      pageCount: model.pages.length,
      lang,
      prefs: loadAloudPrefs(),
    })
    setSession({ reader, flow, places, drawn })
    void reader
      .start(latest.current.currentPage, (own) => places.firstInView(own))
      .then((reads) => {
        if (reads) return
        close()
        host.showToast(t('pdfAloudNoText'))
        onNoText()
      })
  }, [close, host, lang, model, onNoText, t])

  useEffect(() => session?.reader.coverChanged(), [session, tape])

  // ── the pages go along ──
  const following = useRef(true)
  const sentence = state?.sentence ?? null
  const show = useCallback((of: Session, target: AloudSentence) => {
    const [box] = sentenceBoxes(of.flow.peek(target.pageIndex), target)
    const { viewer } = latest.current
    if (box) viewer?.scrollToPageRect(target.pageIndex, box)
    else viewer?.scrollToPage(target.pageIndex)
  }, [])
  useEffect(() => {
    if (!session || !sentence) return
    if (session.places.inView(sentence)) following.current = true
    else if (following.current) show(session, sentence)
  }, [session, sentence, show])

  // ── the hand on the pages: moving them, and a tap on a sentence ──
  useEffect(() => {
    if (!session) return
    following.current = true
    const { reader, flow, places } = session
    const onPages = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null
      return target && places.scroller()?.contains(target) ? target : null
    }
    const onMove = (event: Event) => {
      if (onPages(event)) following.current = false
    }
    let pressedAt = 0
    const onDown = (event: Event) => {
      pressedAt = event.timeStamp
    }
    const onClick = (event: MouseEvent) => {
      const target = onPages(event)
      if (!target || event.timeStamp - pressedAt > TAP_MS) return
      if (target.closest('a, button, input, textarea, [role="button"]')) return
      if (document.getSelection()?.isCollapsed === false) return
      const index = Number(target.closest<HTMLElement>('[data-page]')?.dataset.page ?? NaN)
      const page = Number.isNaN(index) ? null : flow.peek(index)
      const hit = page && places.under(event.clientX, event.clientY, aloudSentences(page, lang))
      if (!hit) return
      following.current = true
      void reader.readFrom(hit)
    }
    document.addEventListener('touchmove', onMove, { capture: true, passive: true })
    document.addEventListener('wheel', onMove, { capture: true, passive: true })
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('touchmove', onMove, true)
      document.removeEventListener('wheel', onMove, true)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick)
    }
  }, [session, lang])

  // ── why it stopped ──
  const reason = state?.reason ?? null
  const missing = state?.lang ?? null
  useEffect(() => {
    const key = reason && PAUSE_KEYS[reason]
    if (!key) return
    const language = languageName(lang, missing ?? lang)
    host.showToast({ message: t(key, { language }), tone: 'error' })
  }, [host, lang, missing, reason, t])

  const moreItems = useMemo(
    (): EditorQuickActionItem[] =>
      mode === 'view' && !session
        ? [
            {
              id: 'pdfAloud',
              section: 'read',
              label: t('pdfAloudMenu'),
              icon: <IconAloud size={iconPx('m')} />,
              onPress: open,
            },
          ]
        : [],
    [mode, session, open, t],
  )
  const renderPageOverlay = useMemo(
    () =>
      session
        ? (page: PdfPageOverlayContext) => <SpokenMark session={session} page={page} />
        : undefined,
    [session],
  )

  return {
    moreItems,
    renderPageOverlay,
    spoken: sentence,
    bottomBar: session && mode === 'view' && (
      <AloudBar
        client={host.client}
        reader={session.reader}
        prefs={prefs}
        lang={lang}
        t={t}
        onPrefs={(next) => {
          setPrefs(next)
          saveAloudPrefs(next)
          session.reader.setPrefs(next)
        }}
        onStep={() => {
          following.current = true
        }}
        onClose={leave}
      />
    ),
  }
}
