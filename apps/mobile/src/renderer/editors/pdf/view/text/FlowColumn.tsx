// The document as running text in the width of the screen. The pages near the view are in the
// document, the others are room above and below. The place being read stays where it is while the
// pages around it come in and find their height, and when the letters or the window change.
import './textView.css'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Button, useDelayedVisible, useFloatingReporter, useFloatingSurface } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { rangesUnder, type FlowPage } from '../../flow'
import type { PdfOpenedDocument } from '../model'
import { resolveDestPageIndex } from '../outline'
import { FlowPageBody } from './FlowPageBody'
import type { FlowLink } from './FlowRun'
import { PageHeights, pageStart, readingLine, type FlowPlace } from './flowPlace'
import type { PdfTextViewHandle, PdfTextViewProps } from './PdfTextView'
import { textPlaceTop } from './textPlace'
import { TEXT_SIZES, useTextSizeStep } from './textSize'
import { useFlowPages, type FlowRangeOfPages } from './useFlowPages'

type PdfRect = readonly [number, number, number, number]

export interface FlowColumnProps extends PdfTextViewProps {
  /** Shows this page as it is printed. */
  readonly onShowPage: (pageIndex: number) => void
}

/** Documents whose reader was offered to have the scans recognized. */
const offered = new WeakSet<PdfOpenedDocument>()

/** Languages written from the right, as `FlowPage.lang` and the app name them. */
const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'dv', 'syr'])

/** Room above and below the view that has its pages, in heights of the view. */
const NEAR = 1.5

const noteOf = (page: FlowPage | 'failed'): MobileStringKey | null => {
  if (page === 'failed') return 'pdfViewPageBroken'
  switch (page.status) {
    case 'scanned':
      return 'pdfFlowScanned'
    case 'degraded':
      return page.blocks.length > 0 ? 'pdfFlowDoubtful' : 'pdfFlowUnreadable'
    case 'empty':
      return 'pdfFlowEmpty'
    default:
      return null
  }
}

export const FlowColumn = forwardRef<PdfTextViewHandle, FlowColumnProps>(function FlowColumn(
  {
    model,
    startPage,
    paper,
    lang,
    t,
    onCurrentPageChange,
    onOpenExternalUrl,
    onShowPage,
    onNoText,
    hits,
    spoken,
    tape,
  },
  ref,
) {
  const count = model.pages.length
  const start = Math.min(Math.max(startPage, 0), Math.max(0, count - 1))
  const scrollRef = useRef<HTMLDivElement>(null)
  const columnRef = useRef<HTMLElement>(null)
  const floating = useFloatingReporter()
  const size = TEXT_SIZES[useTextSizeStep()]!

  const [width, setWidth] = useState(0)
  const heights = useMemo(
    // about a screen and a half of text on a page
    () => new PageHeights(count, Math.max(400, window.innerHeight * 1.5)),
    // other letters or another width: every page has another height
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, size, width],
  )
  heights.settle()
  const [range, setRange] = useState<FlowRangeOfPages>({
    first: Math.max(0, start - 1),
    last: Math.min(count - 1, start + 1),
  })
  const rangeRef = useRef(range)
  const [current, setCurrent] = useState(start)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const place = useRef<FlowPlace>(pageStart(start))
  /** The page the person was taken to stays the current one until they move on. */
  const wentTo = useRef<number | null>(start)
  /** The scroll position this code left; another one is the reader's doing. */
  const left = useRef(0)
  /** Where to go once its page is read. */
  const sought = useRef<{ page: number; rect: PdfRect } | null>(null)
  // where the tape is has to be known first, or what it hides would show
  const { unread = false, whenRead } = tape ?? {}
  useEffect(() => {
    if (unread) void whenRead?.()
  }, [unread, whenRead])
  const pages = useFlowPages(model, range, current, unread)

  const sectionOf = (page: number) =>
    columnRef.current?.querySelector<HTMLElement>(`:scope > [data-page="${page}"]`) ?? null

  const scrollTo = useCallback(
    (top: number) => {
      const el = scrollRef.current
      if (!el) return
      const to = Math.min(Math.max(top, 0), el.scrollHeight - el.clientHeight)
      if (Math.abs(el.scrollTop - to) >= 1) {
        floating.programScroll()
        el.scrollTop = to
      }
      left.current = el.scrollTop
      place.current = { ...place.current, scrollTop: el.scrollTop }
    },
    [floating],
  )

  /** The pages that belong in the document for what is in view, those with a selection too. */
  const updateRange = useCallback(() => {
    const el = scrollRef.current
    const column = columnRef.current
    if (!el || !column) return
    const top = el.scrollTop - column.offsetTop
    const near = NEAR * Math.max(el.clientHeight, 1)
    let first = heights.at(top - near).page
    let last = heights.at(top + el.clientHeight + near).page
    const picked = document.getSelection()
    if (picked && !picked.isCollapsed) {
      for (const node of [picked.anchorNode, picked.focusNode]) {
        const holder = node instanceof Element ? node : node?.parentElement
        const page = column.contains(node) ? holder?.closest<HTMLElement>('[data-page]') : null
        if (!page) continue
        first = Math.min(first, Number(page.dataset.page))
        last = Math.max(last, Number(page.dataset.page))
      }
    }
    const old = rangeRef.current
    if (old.first === first && old.last === last) return
    rangeRef.current = { first, last }
    setRange(rangeRef.current)
  }, [heights])

  /** Notes what stands at the top of the view. */
  const notePlace = useCallback(() => {
    const el = scrollRef.current
    const column = columnRef.current
    if (!el || !column) return
    const viewTop = el.getBoundingClientRect().top
    const under = (list: Iterable<HTMLElement>) => {
      for (const one of list) {
        const box = one.getBoundingClientRect()
        if (box.bottom > viewTop + 1) return { one, box }
      }
      return null
    }
    const sections = column.querySelectorAll<HTMLElement>(':scope > [data-page]')
    const section = under(sections)
    if (!section || section.box.top > viewTop + el.clientHeight) {
      // flung past the pages that are there
      const { page, into } = heights.at(el.scrollTop - column.offsetTop)
      place.current = { page, block: null, below: 0, gone: into, scrollTop: el.scrollTop }
      return
    }
    const block = under(section.one.querySelectorAll<HTMLElement>('[data-block]'))
    const { box } = block ?? section
    const above = viewTop - box.top
    place.current = {
      page: Number(section.one.dataset.page),
      block: block ? Number(block.one.dataset.block) : null,
      below: Math.max(0, -above),
      gone: above > 0 ? above / Math.max(box.height, 1) : 0,
      scrollTop: el.scrollTop,
    }
  }, [heights])

  const noteCurrent = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    let page = wentTo.current
    if (page === null) {
      const viewTop = el.getBoundingClientRect().top
      const max = el.scrollHeight - el.clientHeight
      const line = viewTop + readingLine(el.scrollTop, max, el.clientHeight)
      page = place.current.page
      for (const section of columnRef.current?.querySelectorAll<HTMLElement>(
        ':scope > [data-page]',
      ) ?? []) {
        if (section.getBoundingClientRect().top <= line) {
          page = Math.max(page, Number(section.dataset.page))
        }
      }
    }
    setCurrent(page)
  }, [])

  /** Puts what was at the top of the view back there. */
  const keepPlace = useCallback(() => {
    const el = scrollRef.current
    const { page, block, below, gone, scrollTop } = place.current
    const section = sectionOf(page)
    if (!el || !section) return
    const target =
      (block === null ? null : section.querySelector<HTMLElement>(`[data-block="${block}"]`)) ??
      section
    const box = target.getBoundingClientRect()
    // the finger went on since the place was noted, unless a shorter document pulled the view up
    const pulled = scrollTop > el.scrollHeight - el.clientHeight
    const moved = Number.isNaN(scrollTop) || pulled ? 0 : el.scrollTop - scrollTop
    const wanted = (gone > 0 ? -gone * box.height : below) - moved
    const now = box.top - el.getBoundingClientRect().top
    scrollTo(el.scrollTop + now - wanted)
  }, [scrollTo])

  // after every change of what is drawn: the heights are known now, and the place is kept
  useLayoutEffect(() => {
    const column = columnRef.current
    // under another screen nothing has a height, and nothing moves
    if (!column || !scrollRef.current?.clientHeight) return
    for (const section of column.querySelectorAll<HTMLElement>(':scope > [data-page]')) {
      const page = Number(section.dataset.page)
      if (pages.has(page)) heights.set(page, section.offsetHeight)
    }
    keepPlace()
    const target = sought.current
    const page = target ? pages.get(target.page) : undefined
    if (target && page) {
      sought.current = null
      const [range] = page === 'failed' ? [] : rangesUnder(page, [[...target.rect]])
      const section = sectionOf(target.page)
      const top = range && section ? textPlaceTop(section, range.key, range.start) : null
      const el = scrollRef.current
      if (el && top !== null) {
        scrollTo(el.scrollTop + top - el.getBoundingClientRect().top - el.clientHeight / 3)
        notePlace()
      }
    }
    updateRange()
    noteCurrent()
  })

  // the window, a panel beside it or a font that came late
  useEffect(() => {
    const el = scrollRef.current
    const column = columnRef.current
    if (!el || !column) return
    const measure = () => {
      if (el.clientHeight === 0) return
      setWidth(column.clientWidth)
      redraw()
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    observer.observe(column)
    return () => observer.disconnect()
  }, [])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    if (Math.abs(el.scrollTop - left.current) > 1) {
      wentTo.current = null
      sought.current = null
      left.current = el.scrollTop
      notePlace()
    }
    updateRange()
    noteCurrent()
  }, [notePlace, noteCurrent, updateRange])

  useEffect(() => {
    onCurrentPageChange(current)
  }, [current, onCurrentPageChange])

  const shown = pages.get(current)
  const noText = shown !== undefined && shown !== 'failed' && shown.status === 'scanned'
  const onNoTextRef = useRef(onNoText)
  onNoTextRef.current = onNoText
  useEffect(() => {
    if (!noText || !onNoTextRef.current || offered.has(model)) return
    offered.add(model)
    onNoTextRef.current(current)
  }, [noText, current, model])

  const scrollToPage = useCallback(
    (pageIndex: number) => {
      const page = Math.min(Math.max(pageIndex, 0), Math.max(0, count - 1))
      place.current = pageStart(page)
      wentTo.current = page
      sought.current = null
      const { first, last } = rangeRef.current
      if (page < first || page > last) {
        rangeRef.current = { first: Math.max(0, page - 1), last: Math.min(count - 1, page + 1) }
        setRange(rangeRef.current)
      }
      setCurrent(page)
      redraw()
    },
    [count],
  )
  useImperativeHandle(
    ref,
    (): PdfTextViewHandle => ({
      scrollToPage,
      scrollToPageRect(pageIndex, rect) {
        scrollToPage(pageIndex)
        sought.current = { page: pageIndex, rect }
      },
    }),
    [scrollToPage],
  )

  const onLink = useCallback(
    (link: FlowLink) => {
      if (link.url) onOpenExternalUrl?.(link.url)
      else {
        void resolveDestPageIndex(model.proxy, link.dest).then((page) => {
          if (page !== null) scrollToPage(page)
        })
      }
    },
    [model, onOpenExternalUrl, scrollToPage],
  )

  useFloatingSurface(scrollRef)
  const waiting = useDelayedVisible(count > 0 && !pages.get(current))

  const mounted = Array.from({ length: range.last - range.first + 1 }, (_, i) => range.first + i)
  return (
    <div
      ref={scrollRef}
      className="m-pdf-flow"
      data-paper={paper}
      style={{ '--m-flow-scale': size } as CSSProperties}
      onScroll={onScroll}
      role="region"
      aria-label={t('pdfLookText')}
      // moved with the keyboard like any long text
      tabIndex={0}
      data-testid="pdf-text-view"
    >
      <article ref={columnRef} className="m-pdf-flow-column">
        <div style={{ height: heights.between(0, range.first) }} aria-hidden="true" />
        {count > 0 &&
          mounted.map((i) => {
            const page = pages.get(i)
            const note = page ? noteOf(page) : null
            const own = page && page !== 'failed' ? page.lang : undefined
            return (
              <section
                key={i}
                data-page={i}
                aria-label={t('pdfViewPageLabel', { page: i + 1 })}
                aria-busy={!page}
                lang={own ?? lang}
                // the document reads its own way, whatever the language of the app
                dir={RTL_LANGS.has(own ?? '') ? 'rtl' : 'ltr'}
                style={page ? undefined : { minHeight: heights.of(i) }}
              >
                {!page && waiting && (
                  <div className="m-pdf-flow-waiting" data-testid="pdf-flow-waiting">
                    <span />
                    <span />
                    <span />
                    <span />
                    {i === current && <p role="status">{t('pdfViewLoading')}</p>}
                  </div>
                )}
                {note && (
                  <div
                    className="m-pdf-flow-note"
                    lang={lang}
                    dir={RTL_LANGS.has(lang) ? 'rtl' : 'ltr'}
                    data-testid="pdf-flow-note"
                  >
                    <p>{t(note)}</p>
                    <Button onClick={() => onShowPage(i)} data-testid="pdf-flow-show-page">
                      {t('pdfFlowShowPage')}
                    </Button>
                  </div>
                )}
                {page && page !== 'failed' && (
                  <FlowPageBody
                    model={model}
                    page={page}
                    hits={hits?.get(i)}
                    spoken={spoken?.pageIndex === i ? spoken : null}
                    columnWidth={width}
                    t={t}
                    onLink={onLink}
                    tape={tape}
                  />
                )}
              </section>
            )
          })}
        <div style={{ height: heights.between(range.last + 1, count) }} aria-hidden="true" />
      </article>
    </div>
  )
})
