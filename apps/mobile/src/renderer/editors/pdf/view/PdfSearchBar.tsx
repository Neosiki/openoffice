// Find bar over the document: PC search.ts rules (case and width folded), the
// hits painted on their pages, previous/next jumping to each hit.
import { IconButton, iconPx } from '../../../ds'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { searchInIndex, type SearchMatch } from '../../../../../../pdf/src/renderer/search'
import { IconClose } from '../../../components/MobileIcons'
import type { MobileStringKey } from '../../../i18n/strings'
import { byPage, type WritingHit } from '../features/ink/words/writingSearch'
import { indexWithOcr, ocrPagesOf } from '../ocr/ocrPages'
import { IconPdfChevronDown, IconPdfChevronUp, IconPdfSearch } from './icons'
import type { PdfOpenedDocument } from './model'
import type { PdfPageHits } from './PdfViewer'

const SEARCH_DELAY_MS = 250

/** A place that was found: in the text of the document or in handwriting. */
export type PdfFound = SearchMatch | WritingHit
type Place = Pick<PdfFound, 'pageIndex' | 'rects'>

/** Handwriting for the find bar (features/ink/words/useFindWriting). */
export interface PdfWritingSearch {
  readonly subscribe: (listener: () => void) => () => void
  /** Grows with what `hits` may answer. */
  readonly version: () => number
  /** Handwriting is still being read: more may be found. */
  readonly busy: () => boolean
  readonly hits: (query: string) => readonly WritingHit[]
  /** The bar is open until the returned function is called. */
  readonly open: () => () => void
  /** A line under the bar, when there is something to offer */
  readonly offer: ReactNode
}

const NO_WRITING: Omit<PdfWritingSearch, 'offer'> = {
  subscribe: () => () => {},
  version: () => 0,
  busy: () => false,
  hits: () => [],
  open: () => () => {},
}

const isWriting = (found: Place): found is WritingHit => !('start' in found)

/** The same place in a later list. A line of handwriting is known by where it lies. */
const isSame = (a: PdfFound, b: PdfFound): boolean =>
  a.pageIndex === b.pageIndex &&
  (isWriting(a)
    ? isWriting(b) && a.rects[0]?.join() === b.rects[0]?.join()
    : !isWriting(b) && a.start === b.start)

/** Hits grouped by page for the viewer; the active match's rects are marked. */
export function hitsByPage(
  matches: readonly Place[],
  activeIndex: number,
  query?: string,
): Map<number, PdfPageHits> {
  type Hits = {
    rects: SearchMatch['rects']
    activeRects: SearchMatch['rects']
    written?: { rect: SearchMatch['rects'][number]; active: boolean }[]
    query?: string
  }
  const out = new Map<number, Hits>()
  matches.forEach((match, i) => {
    const entry: Hits = out.get(match.pageIndex) ?? { rects: [], activeRects: [] }
    const active = i === activeIndex
    if (isWriting(match)) {
      ;(entry.written ??= []).push(...match.rects.map((rect) => ({ rect, active })))
    } else {
      if (query) entry.query = query
      ;(active ? entry.activeRects : entry.rects).push(...match.rects)
    }
    out.set(match.pageIndex, entry)
  })
  return out
}

/** Every hit of `query` in the document (the index is built once per document). */
export async function searchPdf(
  model: Pick<PdfOpenedDocument, 'proxy' | 'searchIndex'>,
  query: string,
): Promise<SearchMatch[]> {
  if (!query.trim()) return []
  const index = await model.searchIndex.get(model.proxy)
  return searchInIndex(indexWithOcr(model, index), query)
}

export function PdfSearchBar({
  model,
  t,
  writing,
  onHitsChange,
  onGoToMatch,
  onMiss,
  onClose,
}: {
  readonly model: PdfOpenedDocument
  readonly t: (key: MobileStringKey) => string
  readonly writing?: PdfWritingSearch
  readonly onHitsChange: (hits: Map<number, PdfPageHits> | null) => void
  readonly onGoToMatch: (match: Place) => void
  /** The whole document was searched and has no hit. */
  readonly onMiss?: () => void
  readonly onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [inText, setInText] = useState<{ query: string; matches: SearchMatch[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const onGoRef = useRef(onGoToMatch)
  onGoRef.current = onGoToMatch
  const onMissRef = useRef(onMiss)
  onMissRef.current = onMiss
  // scanned pages read meanwhile are searched as they come
  const ocrPages = ocrPagesOf(model)
  const recognized = useSyncExternalStore(ocrPages.subscribe, ocrPages.version)
  // lines of handwriting read meanwhile likewise
  const { subscribe, version, busy, hits, open } = writing ?? NO_WRITING
  const read = useSyncExternalStore(subscribe, version)
  const reading = useSyncExternalStore(subscribe, busy)
  useEffect(() => open(), [open])
  /** Where the person went for this query: more pages add hits, but the view stays there. */
  const [went, setWent] = useState<{ query: string; match: PdfFound } | null>(null)

  const matches = useMemo(
    () => inText && byPage<SearchMatch, WritingHit>(inText.matches, hits(inText.query)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` says that `hits` changed
    [inText, hits, read],
  )
  const at = went && went.query === inText?.query ? went.match : null
  const kept = at && matches ? matches.findIndex((match) => isSame(match, at)) : -1
  const active = Math.max(0, kept)

  /** The query that the results on screen are of */
  const searchedRef = useRef('')

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!query.trim()) {
      setInText(null)
      setSearching(false)
      setWent(null)
      return
    }
    let cancelled = false
    if (searchedRef.current !== query) setSearching(true)
    const timer = setTimeout(() => {
      void searchPdf(model, query)
        .catch(() => [])
        .then((found) => {
          if (cancelled) return
          setSearching(false)
          searchedRef.current = query
          setInText({ query, matches: found })
        })
    }, SEARCH_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [model, query, recognized])

  // the first hit is gone to by itself, also when it comes late
  const first = matches && kept < 0 ? matches[0] : undefined
  useEffect(() => {
    if (!first || !inText) return
    setWent({ query: inText.query, match: first })
    onGoRef.current(first)
  }, [first, inText])
  const missed = matches?.length === 0 && !reading
  useEffect(() => {
    if (missed) onMissRef.current?.()
  }, [missed, inText])

  useEffect(() => {
    onHitsChange(matches && matches.length > 0 ? hitsByPage(matches, active, inText?.query) : null)
  }, [matches, active, onHitsChange, inText])

  // the hits go when the bar closes
  useEffect(() => () => onHitsChange(null), [onHitsChange])

  const step = (delta: number) => {
    if (!matches || matches.length === 0) return
    const next = (active + delta + matches.length) % matches.length
    setWent({ query: inText!.query, match: matches[next]! })
    onGoToMatch(matches[next]!)
  }

  const count = matches?.length ?? 0
  const inWriting = count > 0 && isWriting(matches![active]!)
  return (
    <>
      <div className="m-pdf-findbar" role="search" data-testid="pdf-search-bar">
        <IconPdfSearch size={iconPx('m')} />
        <input
          ref={inputRef}
          className="m-pdf-find-input"
          type="search"
          enterKeyHint="search"
          value={query}
          placeholder={t('pdfViewSearchPlaceholder')}
          aria-label={t('pdfViewSearch')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              step(e.shiftKey ? -1 : 1)
            }
          }}
          data-testid="pdf-search-input"
        />
        <span className="m-pdf-find-count" aria-live="polite" data-testid="pdf-search-count">
          {searching || (count === 0 && matches && reading)
            ? t('pdfViewSearching')
            : matches === null
              ? ''
              : count === 0
                ? t('pdfViewSearchNone')
                : `${active + 1} / ${count}${inWriting ? ` · ${t('pdfWordsHit')}` : ''}`}
        </span>
        <IconButton
          onClick={() => step(-1)}
          disabled={count === 0}
          label={t('pdfViewSearchPrev')}
          icon={<IconPdfChevronUp size={iconPx('m')} />}
        />
        <IconButton
          onClick={() => step(1)}
          disabled={count === 0}
          label={t('pdfViewSearchNext')}
          data-testid="pdf-search-next"
          icon={<IconPdfChevronDown size={iconPx('m')} />}
        />
        <IconButton
          onClick={onClose}
          label={t('pdfViewSearchClose')}
          icon={<IconClose size={iconPx('m')} />}
        />
      </div>
      {writing?.offer}
    </>
  )
}
