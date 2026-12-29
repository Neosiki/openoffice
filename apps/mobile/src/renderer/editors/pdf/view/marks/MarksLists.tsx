// The contents and the bookmarks as lists: the same two in the sheet of narrow windows and in the
// panel of wide ones. A press on a row goes there.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import type { Params } from '@genoffice/i18n'
import { IconEdit, IconMore, IconPlus } from '../../../../components/MobileIcons'
import { Button, IconButton, iconPx, ListRow } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { PageBookmark } from '../bookmarks'
import { IconPdfBookmark } from '../icons'
import type { PdfOpenedDocument } from '../model'
import {
  pendingContents,
  readContents,
  rowAt,
  type ContentsRow,
  type ReadingPlace,
} from './contents'
import './marks.css'
import type { PdfMarksChrome } from './marksChrome'
import type { ReadingPlaces } from './readingPlace'

export type MarksTab = 'contents' | 'bookmarks'

/** What both lists are made of, for one open document. */
export interface MarksSource {
  readonly model: PdfOpenedDocument
  /** Left out where the document is only shown: contents without bookmarks. */
  readonly marks?: PdfMarksChrome
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly places: ReadingPlaces
  /** Place of a page among those shown; -1 when it is not. */
  readonly positionOf: (pageIndex: number) => number
  /** How far down its page a height in user space is (0..1). */
  readonly fractionOf: (pageIndex: number, top: number) => number
  readonly onGoTo: (pageIndex: number, top: number | null) => void
  readonly onOpenExternalUrl: (url: string) => void
  /** The page on screen, original index. */
  readonly page: () => number
  /** The name a bookmark there gets: the entry of the contents it is under. */
  readonly nameHere: () => Promise<string>
}

const NOTHING_SAVED: NonNullable<PdfMarksChrome['saved']> = []

export interface ContentsRows {
  /** The contents as they are now; null until they were wanted and read. */
  readonly rows: readonly ContentsRow[] | null
  /** Reads them: thousands of entries of a book take a while, so not before a list shows. */
  readonly want: () => Promise<readonly ContentsRow[]>
}

export function useContentsRows(
  model: PdfOpenedDocument,
  marks: PdfMarksChrome | undefined,
): ContentsRows {
  const saved = marks?.saved ?? NOTHING_SAVED
  const pending = marks?.contents ?? null
  const [wanted, setWanted] = useState<PdfOpenedDocument | null>(null)
  const [read, setRead] = useState<{
    model: PdfOpenedDocument
    rows: readonly ContentsRow[]
  } | null>(null)
  useEffect(() => {
    if (wanted !== model) return
    let live = true
    void readContents(model.proxy, saved).then((rows) => live && setRead({ model, rows }))
    return () => {
      live = false
    }
  }, [model, saved, wanted])
  const rows = useMemo(
    () => (pending ? pendingContents(pending) : read?.model === model ? read.rows : null),
    [pending, read, model],
  )
  const want = useCallback(() => {
    setWanted(model)
    return rows ? Promise.resolve(rows) : readContents(model.proxy, saved)
  }, [rows, model, saved])
  return { rows, want }
}

const beginsAt = (
  { pageIndex, top }: Pick<ContentsRow, 'pageIndex' | 'top'>,
  { positionOf, fractionOf }: Pick<MarksSource, 'positionOf' | 'fractionOf'>,
): ReadingPlace | null => {
  const position = pageIndex === null ? -1 : positionOf(pageIndex)
  if (position < 0) return null
  return { position, fraction: top === null ? 0 : fractionOf(pageIndex!, top) }
}

/** The row the person reads under, for a name or a mark in the list. */
export function currentRowOf(
  rows: readonly ContentsRow[],
  source: Pick<MarksSource, 'places' | 'positionOf' | 'fractionOf'>,
): number {
  const went = source.places.wentTo()
  const taken = went === null ? -1 : rows.findIndex((row) => row.key === went)
  return taken >= 0 ? taken : rowAt(rows, source.places.get(), (row) => beginsAt(row, source))
}

export function ContentsList({
  source,
  contents,
  onPicked,
  onEdit,
}: {
  readonly source: MarksSource
  readonly contents: ContentsRows
  readonly onPicked?: () => void
  readonly onEdit: () => void
}) {
  const { t, places, positionOf, fractionOf, marks } = source
  const { rows, want: wantRows } = contents
  useEffect(() => void wantRows(), [wantRows])
  const current = useSyncExternalStore(
    places.subscribe,
    useCallback(
      () => (rows ? currentRowOf(rows, { places, positionOf, fractionOf }) : -1),
      [rows, places, positionOf, fractionOf],
    ),
  )
  // the bookmarks are entries of the file's outline too: they are left out once they are known
  const want = marks?.want
  useEffect(() => want?.(), [want])
  const listRef = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  useEffect(() => {
    if (current < 0) return
    listRef.current?.children[current]?.scrollIntoView?.({
      block: first.current ? 'center' : 'nearest',
    })
    first.current = false
  }, [current])

  if (rows === null)
    return (
      <p className="m-pdf-sheet-note" role="status">
        {t('pdfViewLoading')}
      </p>
    )
  return (
    <>
      {rows.length === 0 ? (
        <p className="m-pdf-sheet-note" role="status">
          {t('pdfViewOutlineEmpty')}
        </p>
      ) : (
        <div
          ref={listRef}
          className="m-pdf-marks-list"
          role="tree"
          aria-label={t('pdfMarksContents')}
        >
          {rows.map((row, i) => {
            const position = row.pageIndex === null ? -1 : positionOf(row.pageIndex)
            const classes = ['mobile-list-row', 'ds-list-row', 'ds-list-row-one']
            if (row.depth > 0) classes.push('ds-list-row-indented')
            if (i === current) classes.push('ds-list-row-current')
            if (row.bold) classes.push('is-bold')
            if (row.italic) classes.push('is-italic')
            return (
              <button
                key={row.key}
                type="button"
                role="treeitem"
                aria-level={row.depth + 1}
                aria-current={i === current || undefined}
                className={classes.join(' ')}
                style={{ '--ds-row-indent': row.depth } as CSSProperties}
                disabled={row.url === null && position < 0}
                onClick={() => {
                  onPicked?.()
                  if (row.url !== null) return source.onOpenExternalUrl(row.url)
                  source.onGoTo(row.pageIndex!, row.top)
                  places.went(row.key)
                }}
                data-testid="pdf-outline-row"
              >
                <span className="ds-row-text">
                  <span className="ds-list-row-title">
                    {/* its own direction, on the side of the screen's language: the steps show */}
                    <bdi>{row.title}</bdi>
                  </span>
                </span>
                {position >= 0 && (
                  <span className="ds-list-row-trailing m-pdf-marks-page">{position + 1}</span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {marks?.editing && (
        <div className="m-pdf-marks-foot">
          <Button
            variant="ghost"
            wide
            icon={<IconEdit size={iconPx('m')} />}
            onClick={onEdit}
            data-testid="pdf-contents-edit"
          >
            {t('pdfMarksEdit')}
          </Button>
        </div>
      )}
    </>
  )
}

export function BookmarkList({
  source,
  marks,
  onPicked,
  onMenu,
}: {
  readonly source: MarksSource
  readonly marks: PdfMarksChrome
  readonly onPicked?: () => void
  readonly onMenu: (mark: PageBookmark) => void
}) {
  const { t, positionOf } = source
  const { bookmarks, state, want, editing } = marks
  useEffect(want, [want])
  const page = (mark: PageBookmark) => (mark.pageIndex === null ? -1 : positionOf(mark.pageIndex))
  const reading = state === 'reading' || state === 'unread'
  return (
    <>
      {bookmarks.length > 0 ? (
        <div className="m-pdf-marks-list" role="group" aria-label={t('pdfMarksBookmarks')}>
          {bookmarks.map((mark) => {
            const at = page(mark)
            return (
              <div key={mark.key} className="m-pdf-marks-row" data-testid="pdf-bookmark">
                <ListRow
                  title={<span dir="auto">{mark.title}</span>}
                  subtitle={at >= 0 ? t('pdfViewPageLabel', { page: at + 1 }) : undefined}
                  leading={<IconPdfBookmark size={iconPx('m')} />}
                  disabled={at < 0}
                  onPress={() => {
                    onPicked?.()
                    source.onGoTo(mark.pageIndex!, mark.top)
                  }}
                  testId="pdf-bookmark-row"
                />
                {editing && (
                  <IconButton
                    label={t('pdfMarksMore', { title: mark.title })}
                    icon={<IconMore size={iconPx('m')} />}
                    aria-haspopup="dialog"
                    onClick={() => onMenu(mark)}
                    data-testid="pdf-bookmark-more"
                  />
                )}
              </div>
            )
          })}
        </div>
      ) : (
        !reading &&
        state !== 'failed' && (
          <p className="m-pdf-sheet-note" role="status">
            {t('pdfMarksNone')}
          </p>
        )
      )}
      {(reading || state === 'failed') && (
        <p className="m-pdf-sheet-note" role="status">
          {t(reading ? 'pdfMarksReading' : 'pdfMarksReadFailed')}
        </p>
      )}
      {editing && (
        <div className="m-pdf-marks-foot">
          <Button
            variant="ghost"
            wide
            icon={<IconPlus size={iconPx('m')} />}
            onClick={() => {
              const page = source.page()
              // it puts one there, never takes it away
              if (bookmarks.some((b) => b.pageIndex === page)) return
              void source.nameHere().then((title) => editing.toggle(page, title))
            }}
            data-testid="pdf-bookmark-add"
          >
            {t('pdfMarksAdd')}
          </Button>
        </div>
      )}
    </>
  )
}
