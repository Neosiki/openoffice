/**
 * The pages of a scan bundle (spec sections 4.2, 6.1, 6.4, 11).
 *
 * One page is shown large with its tools; more pages are a grid of pictures that a press opens
 * and a drag moves. [Select] turns the bars into the ones for several pages. Leaving keeps the
 * bundle; it is discarded only from its menu. "Scan to insert" uses the same screen without
 * the menu and goes on to the place in the PDF.
 */
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanLook,
} from '@genoffice/mobile-bridge/scan'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconClose, IconMore, IconPlus } from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import {
  ScanDeleteIcon,
  ScanMoveNextIcon,
  ScanMovePrevIcon,
  ScanRotateIcon,
} from '../../components/icons/scan'
import {
  ScanCheckIcon,
  ScanCropIcon,
  ScanDragHandleIcon,
  ScanLookIcon,
  ScanWarningIcon,
} from '../../components/icons/scanReview'
import { ActionList, Button, IconButton, InlineNotice, StickyActions, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { isBookScanAvailable, type BookScanAvailabilityOptions } from './bookAvailability'
import { ScanLookChoices } from './ScanLookChoices'
import { ScanPageFlagBadge, scanFlagCopy } from './ScanPageFlagBadge'
import type { ScanEditorTool } from './ScanPageEditor'
import {
  ScanBar,
  ScanPictureWait,
  ScanScreen,
  ScanTools,
  pageCountText,
  type ScanTool,
} from './ScanScreen'
import { ScanSourceList } from './ScanSourceList'
import { scanUnavailableCopy, type ScanFallbackKind } from './ScanUnavailableView'
import { movePagesBy, movePagesTo } from './scanPageOrder'
import { usePageDrag } from './usePageDrag'
import './scan-review.css'

/**
 * Single visibility gate for the Book row of [Add pages].
 * Follows `isBookScanAvailable(capability)` whenever a book capture handler is attached.
 */
export function canShowBookScanAction(
  capability: ScanCapability | null | undefined,
  onScanBook: (() => void) | undefined,
  options?: BookScanAvailabilityOptions,
): boolean {
  return Boolean(onScanBook) && isBookScanAvailable(capability, options)
}

export interface ScanReviewStepProps {
  /** `'insert'` has no bundle menu, and its main button goes on to the place in the PDF. */
  readonly mode?: 'normal' | 'insert'
  readonly draft: ScanDraftDetail
  /** Thumbnail JPEG base64 map keyed by page ID. */
  readonly thumbnails: Readonly<Record<string, string>>
  /** The only page in full, once it is rendered; its thumbnail is shown until then. */
  readonly largePageUrl?: string | null
  /** The only page is being drawn again after a change. */
  readonly largePageStale?: boolean
  readonly capability: ScanCapability | null
  /** The page to bring into view: the first new one, or the one last opened. */
  readonly selectedIndex: number
  /** Pages on their way into the bundle, shown as empty places. */
  readonly pendingPages?: number
  /** True when the OS document scanner can be launched again. */
  readonly canScanMore: boolean
  readonly busy?: boolean
  /** Why the last scan brought no pages; null once the user has moved on. */
  readonly scanMoreFailure?: ScanFallbackKind | null
  readonly onOpenPageEditor: (index: number, tool?: ScanEditorTool) => void
  readonly onReorderPages: (pageIds: readonly string[]) => void
  readonly onRotatePage: (pageId: string) => void
  /** Asks before it deletes. */
  readonly onDeletePages: (pageIds: readonly string[]) => void
  readonly onBatchRotatePages: (pageIds: readonly string[]) => void
  readonly onBatchSetLook: (pageIds: readonly string[], look: ScanLook) => void
  readonly onScanMore: () => void
  /** Opens the book camera; its row shows only when `canShowBookScanAction` allows. */
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
  readonly onDiscardDraft: () => void
  readonly onBack: () => void
  readonly onNext: () => void
}

const ADD_TEST_IDS = { doc: 'scan-add-more', book: 'scan-add-book', photos: 'scan-add-photos' }

export function ScanReviewStep({
  mode = 'normal',
  draft,
  thumbnails,
  largePageUrl = null,
  largePageStale = false,
  capability,
  selectedIndex,
  pendingPages = 0,
  canScanMore,
  busy = false,
  scanMoreFailure = null,
  onOpenPageEditor,
  onReorderPages,
  onRotatePage,
  onDeletePages,
  onBatchRotatePages,
  onBatchSetLook,
  onScanMore,
  onScanBook,
  onImportPhotos,
  onDiscardDraft,
  onBack,
  onNext,
}: ScanReviewStepProps) {
  const { t } = useMobileLocale()
  const isInsertMode = mode === 'insert'
  const pages = draft.pages
  const ids = useMemo(() => pages.map((p) => p.id), [pages])
  const single = pages.length === 1 && pendingPages === 0 ? pages[0]! : null

  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [lookOpen, setLookOpen] = useState(false)
  const [sheet, setSheet] = useState<'add' | 'menu' | null>(null)
  const [explainedId, setExplainedId] = useState<string | null>(null)
  const [movedTo, setMovedTo] = useState<number | null>(null)
  const cells = useRef(new Map<string, HTMLElement>())

  const isSelecting = selecting && pages.length > 1
  const pickedIds = ids.filter((id) => picked.has(id))
  const pickedReadable = pages.filter((p) => picked.has(p.id) && !p.damaged).map((p) => p.id)
  const allPicked = pickedIds.length === ids.length
  const readableCount = pages.filter((p) => !p.damaged).length
  const flagged = pages.filter((p) => !p.damaged && p.flags.length > 0)
  const explained = pages.find((p) => p.id === explainedId) ?? null

  const endSelecting = () => {
    setSelecting(false)
    setPicked(new Set())
    setLookOpen(false)
  }
  useBackLayer(isSelecting, () => (lookOpen ? setLookOpen(false) : endSelecting()))

  // One page is left: there is nothing to select from any more.
  useEffect(() => {
    if (pages.length <= 1) endSelecting()
  }, [pages.length])

  const shownIndex = useRef(selectedIndex)
  useEffect(() => {
    if (shownIndex.current === selectedIndex) return
    shownIndex.current = selectedIndex
    const id = ids[selectedIndex]
    if (id) cells.current.get(id)?.scrollIntoView?.({ block: 'nearest' })
  }, [ids, selectedIndex])

  const reorder = (moving: ReadonlySet<string>, next: readonly string[] | null) => {
    if (!next) return
    onReorderPages(next)
    setMovedTo(next.findIndex((id) => moving.has(id)) + 1)
  }

  const { drag, listRef, tileRef, tileProps, pictureDown, gripDown, endedJustNow } = usePageDrag({
    ids,
    disabled: isSelecting || busy,
    onDrop: (id, gap) => {
      const moving = new Set([id])
      reorder(moving, movePagesTo(ids, moving, gap))
    },
  })

  const press = (page: ScanDraftPage, index: number) => {
    if (endedJustNow()) return
    if (isSelecting) {
      setPicked((prev) => {
        const next = new Set(prev)
        if (!next.delete(page.id)) next.add(page.id)
        return next
      })
    } else if (page.damaged) {
      setExplainedId(page.id)
    } else {
      onOpenPageEditor(index)
    }
  }

  const showFirstFlagged = () => {
    const cell = flagged[0] && cells.current.get(flagged[0].id)
    cell?.scrollIntoView?.({ block: 'center' })
    cell?.querySelector<HTMLElement>('.scan-flag')?.focus({ preventScroll: true })
  }

  // One notice at a time: the answer to the last press comes before the standing ones.
  const failure = scanMoreFailure ? scanUnavailableCopy(scanMoreFailure) : null
  let notice: ReactNode = null
  if (failure) {
    notice = (
      <InlineNotice
        tone="warning"
        message={`${t(failure.title)} ${t(failure.body)}`}
        testId="scan-more-failure"
      />
    )
  } else if (draft.hasDamagedPages) {
    notice = (
      <InlineNotice
        tone="warning"
        message={t('scanDamagedPagesNotice')}
        testId="scan-damaged-pages-notice"
      />
    )
  } else if (flagged.length > 0 && !isSelecting) {
    notice = (
      <InlineNotice
        message={
          <span className="scan-flag-summary">
            <ScanWarningIcon size={iconPx('m')} />
            <span>{t('scanFlagSummary', { n: flagged.length })}</span>
          </span>
        }
        action={
          single ? undefined : (
            <Button variant="ghost" onClick={showFirstFlagged} data-testid="scan-flag-show-first">
              {t('scanFlagShowFirst')}
            </Button>
          )
        }
        testId="scan-flag-summary"
      />
    )
  }

  const bar = isSelecting ? (
    <ScanBar
      title={t('scanMultiSelectCount', { n: pickedIds.length })}
      onBack={endSelecting}
      start={
        <IconButton
          label={t('scanClose')}
          icon={<IconClose size={iconPx('m')} />}
          onClick={endSelecting}
          data-testid="scan-select-close"
        />
      }
    >
      <Button
        variant="ghost"
        disabled={busy}
        onClick={() => setPicked(allPicked ? new Set() : new Set(ids))}
        data-testid="scan-batch-select-all"
      >
        {t(allPicked ? 'scanDeselectAll' : 'scanSelectAll')}
      </Button>
    </ScanBar>
  ) : (
    <ScanBar
      title={isInsertMode ? t('scanInsertTitle') : draft.name}
      subtitle={pageCountText(t, pages.length)}
      onBack={onBack}
    >
      {pages.length > 1 && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => setSelecting(true)}
          data-testid="scan-multiselect-toggle"
        >
          {t('scanSelect')}
        </Button>
      )}
      {!isInsertMode && (
        <IconButton
          label={t('scanBundleMenu')}
          icon={<IconMore size={iconPx('m')} />}
          aria-haspopup="dialog"
          onClick={() => setSheet('menu')}
          data-testid="scan-bundle-menu"
        />
      )}
    </ScanBar>
  )

  const batchTools: readonly ScanTool[] = [
    {
      id: 'rotate',
      labelKey: 'scanEditorTabRotate',
      icon: <ScanRotateIcon size={iconPx('l')} />,
      disabled: busy || pickedReadable.length === 0,
      onPress: () => onBatchRotatePages(pickedReadable),
      testId: 'scan-batch-rotate',
    },
    {
      id: 'look',
      labelKey: 'scanBatchLook',
      icon: <ScanLookIcon size={iconPx('l')} />,
      disabled: busy || pickedReadable.length === 0,
      onPress: () => setLookOpen(true),
      testId: 'scan-batch-look',
    },
    {
      id: 'earlier',
      labelKey: 'scanMoveEarlierShort',
      icon: <ScanMovePrevIcon size={iconPx('l')} className="scan-icon-inline" />,
      disabled: busy || !movePagesBy(ids, picked, -1),
      onPress: () => reorder(picked, movePagesBy(ids, picked, -1)),
      testId: 'scan-page-move-prev',
    },
    {
      id: 'later',
      labelKey: 'scanMoveLaterShort',
      icon: <ScanMoveNextIcon size={iconPx('l')} className="scan-icon-inline" />,
      disabled: busy || !movePagesBy(ids, picked, 1),
      onPress: () => reorder(picked, movePagesBy(ids, picked, 1)),
      testId: 'scan-page-move-next',
    },
    {
      id: 'delete',
      labelKey: 'scanBatchDelete',
      icon: <ScanDeleteIcon size={iconPx('l')} />,
      danger: true,
      disabled: busy || pickedIds.length === 0,
      onPress: () => onDeletePages(pickedIds),
      testId: 'scan-batch-delete',
    },
  ]

  const singleTools: readonly ScanTool[] = single
    ? [
        {
          id: 'crop',
          labelKey: 'scanEditorTabCrop',
          icon: <ScanCropIcon size={iconPx('l')} />,
          disabled: busy || single.damaged,
          onPress: () => onOpenPageEditor(0, 'crop'),
          testId: 'scan-page-crop',
        },
        {
          id: 'rotate',
          labelKey: 'scanEditorTabRotate',
          icon: <ScanRotateIcon size={iconPx('l')} />,
          disabled: busy || single.damaged,
          onPress: () => onRotatePage(single.id),
          testId: 'scan-page-rotate',
        },
        {
          id: 'look',
          labelKey: 'scanEditorTabLook',
          icon: <ScanLookIcon size={iconPx('l')} />,
          disabled: busy || single.damaged,
          onPress: () => onOpenPageEditor(0, 'look'),
          testId: 'scan-page-look',
        },
        {
          id: 'delete',
          labelKey: 'scanBatchDelete',
          icon: <ScanDeleteIcon size={iconPx('l')} />,
          danger: true,
          disabled: busy,
          onPress: () => onDeletePages([single.id]),
          testId: 'scan-page-delete',
        },
      ]
    : []

  let foot: ReactNode
  if (isSelecting && lookOpen) {
    foot = (
      <div className="scan-foot">
        <div className="scan-panel" data-testid="scan-batch-look-options">
          <ScanLookChoices
            value={null}
            disabled={busy || pickedReadable.length === 0}
            onChange={(look) => {
              onBatchSetLook(pickedReadable, look)
              setLookOpen(false)
            }}
            testId="scan-batch-look-group"
            optionTestId="scan-batch-look"
          />
          <div className="scan-panel-end">
            <Button onClick={() => setLookOpen(false)} data-testid="scan-batch-look-cancel">
              {t('scanNoticeCancel')}
            </Button>
          </div>
        </div>
      </div>
    )
  } else if (isSelecting) {
    foot = (
      <div className="scan-foot">
        <ScanTools label={t('scanSelect')} tools={batchTools} testId="scan-batch-toolbar" />
      </div>
    )
  } else {
    foot = (
      <StickyActions testId={isInsertMode ? 'scan-insert-actions' : 'scan-review-actions'}>
        <Button
          variant="secondary"
          wide
          icon={<IconPlus size={iconPx('m')} />}
          disabled={busy}
          onClick={() => setSheet('add')}
          data-testid="scan-add-pages"
        >
          {t('scanAddPages')}
        </Button>
        <Button
          variant="primary"
          wide
          disabled={busy || readableCount === 0}
          onClick={onNext}
          data-testid={isInsertMode ? 'scan-insert-confirm' : 'scan-review-next'}
        >
          {t(isInsertMode ? 'scanInsertNext' : 'scanMakeFile')}
        </Button>
      </StickyActions>
    )
  }

  const addFrom = (open: () => void) => () => {
    setSheet(null)
    open()
  }

  return (
    <ScanScreen
      wide
      bar={bar}
      foot={foot}
      testId={isInsertMode ? 'scan-insert-review-step' : 'scan-review-step'}
    >
      {notice && <div className="scan-notice">{notice}</div>}

      <ol
        ref={(element) => {
          listRef.current = element
        }}
        className="scan-grid"
        data-one={single ? 'true' : undefined}
        data-dragging={drag ? 'true' : undefined}
        // a long press here takes the page along; it opens no menu of the browser
        onContextMenu={(event) => event.preventDefault()}
        data-testid="scan-thumb-list"
      >
        {pages.map((page, index) => {
          const on = isSelecting && picked.has(page.id)
          const dragged = drag?.id === page.id
          const drop =
            drag?.gap === index
              ? 'before'
              : drag?.gap === pages.length && index === pages.length - 1
                ? 'after'
                : undefined
          const thumb = thumbnails[page.id]
          const url = (single && largePageUrl) || (thumb ? `data:image/jpeg;base64,${thumb}` : null)
          const notes = page.damaged
            ? [t('scanPageDamagedLabel')]
            : page.flags.map((f) => t(scanFlagCopy(f).title))
          return (
            <li
              key={page.id}
              ref={(element) => {
                tileRef(page.id)(element)
                if (element) cells.current.set(page.id, element)
                else cells.current.delete(page.id)
              }}
              className="scan-page"
              data-dragged={dragged ? 'true' : undefined}
              data-drop={drop}
              style={
                dragged && drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined
              }
              {...tileProps}
              data-testid={`scan-thumb-item-${index}`}
            >
              <button
                type="button"
                className="scan-page-btn"
                aria-pressed={isSelecting ? on : undefined}
                data-damaged={page.damaged ? 'true' : undefined}
                onPointerDown={pictureDown(page.id)}
                onClick={() => press(page, index)}
                data-testid={`scan-thumb-${index}`}
              >
                <span className="mobile-sr-only">
                  {[t('scanPageLabel', { n: index + 1 }), ...notes].join(', ')}
                </span>
                {page.damaged ? (
                  <span className="scan-page-damaged" aria-hidden="true">
                    <ScanWarningIcon size={iconPx('l')} />
                    {t('scanPageDamagedLabel')}
                  </span>
                ) : url ? (
                  <>
                    <img src={url} alt="" draggable={false} />
                    {single && (
                      <ScanPictureWait
                        active={largePageStale}
                        stale
                        label={t('scanPageLabel', { n: index + 1 })}
                      />
                    )}
                  </>
                ) : (
                  <span className="scan-page-placeholder" aria-hidden="true">
                    {index + 1}
                  </span>
                )}
              </button>
              {!single && (
                <div className="scan-page-foot">
                  <span className="scan-page-no" aria-hidden="true">
                    {index + 1}
                  </span>
                  {isSelecting ? (
                    <span className="scan-check" data-on={on} aria-hidden="true">
                      {on && <ScanCheckIcon size={iconPx('s')} />}
                    </span>
                  ) : (
                    <>
                      {!page.damaged && (
                        <ScanPageFlagBadge
                          flags={page.flags}
                          pageIndex={index}
                          disabled={busy}
                          onPress={() => setExplainedId(page.id)}
                        />
                      )}
                      {pages.length > 1 && (
                        <span
                          className="scan-grip"
                          aria-hidden="true"
                          onPointerDown={gripDown(page.id)}
                          data-testid={`scan-thumb-drag-handle-${index}`}
                        >
                          <ScanDragHandleIcon size={iconPx('m')} />
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          )
        })}
        {Array.from({ length: pendingPages }, (_, i) => (
          <li key={`pending-${i}`} className="scan-page" aria-hidden="true">
            <span className="scan-page-btn" data-testid="scan-page-pending">
              <span className="scan-page-placeholder">{pages.length + i + 1}</span>
            </span>
            <div className="scan-page-foot" />
          </li>
        ))}
      </ol>

      {single && (
        <div className="scan-single-tools">
          {!single.damaged && single.flags.length > 0 && (
            <ScanPageFlagBadge
              flags={single.flags}
              pageIndex={0}
              disabled={busy}
              onPress={() => setExplainedId(single.id)}
            />
          )}
          <ScanTools
            label={t('scanEditorHeading')}
            tools={singleTools}
            testId="scan-page-toolbar"
          />
        </div>
      )}

      <p className="mobile-sr-only" role="status" data-testid="scan-moved-status">
        {movedTo !== null && t('scanMovedStatus', { n: movedTo })}
      </p>

      <div>
        <Sheet
          open={sheet === 'add'}
          title={t('scanAddPages')}
          closeLabel={t('scanClose')}
          onClose={() => setSheet(null)}
          initialDetent="auto"
          testId="scan-add-sheet"
        >
          <ScanSourceList
            plain
            busy={busy}
            onDocument={canScanMore ? addFrom(onScanMore) : undefined}
            onBook={
              onScanBook && canShowBookScanAction(capability, onScanBook)
                ? addFrom(onScanBook)
                : undefined
            }
            onPhotos={addFrom(onImportPhotos)}
            testIds={ADD_TEST_IDS}
          />
        </Sheet>

        <Sheet
          open={sheet === 'menu'}
          title={draft.name}
          closeLabel={t('scanClose')}
          onClose={() => setSheet(null)}
          initialDetent="auto"
          testId="scan-bundle-sheet"
        >
          <ActionList
            items={[
              {
                id: 'discard',
                label: t('scanDiscardDraft'),
                icon: <ScanDeleteIcon size={iconPx('m')} />,
                danger: true,
                disabled: busy,
                testId: 'scan-discard-draft',
                onSelect: addFrom(onDiscardDraft),
              },
            ]}
          />
        </Sheet>

        <Sheet
          open={explained !== null}
          title={t('scanPageLabel', { n: explained ? ids.indexOf(explained.id) + 1 : 0 })}
          closeLabel={t('scanClose')}
          onClose={() => setExplainedId(null)}
          initialDetent="auto"
          testId="scan-page-sheet"
        >
          {explained && (
            <div className="scan-page-sheet">
              {explained.damaged ? (
                <p>{t('scanDamagedPagesNotice')}</p>
              ) : (
                explained.flags.map((flag) => (
                  <div key={flag} data-testid="scan-flag-explanation">
                    <h3>{t(scanFlagCopy(flag).title)}</h3>
                    <p>{t(scanFlagCopy(flag).desc)}</p>
                  </div>
                ))
              )}
              <div className="scan-page-sheet-actions">
                <Button
                  variant="danger"
                  wide
                  disabled={busy}
                  onClick={() => {
                    setExplainedId(null)
                    onDeletePages([explained.id])
                  }}
                  data-testid="scan-page-sheet-delete"
                >
                  {t('scanBatchDelete')}
                </Button>
                {!explained.damaged && (
                  <Button
                    variant="primary"
                    wide
                    onClick={() => {
                      setExplainedId(null)
                      onOpenPageEditor(ids.indexOf(explained.id))
                    }}
                    data-testid="scan-page-sheet-edit"
                  >
                    {t('scanEditorHeading')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </Sheet>
      </div>
    </ScanScreen>
  )
}
