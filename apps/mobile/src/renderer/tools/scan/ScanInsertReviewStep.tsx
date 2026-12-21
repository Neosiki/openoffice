/**
 * Ephemeral review screen for PDF editor "Scan to insert" (spec §3, §8).
 *
 * Preserves full page review and editing (drag reorder, multi-select batch ops, full-screen
 * page editor, add more document/book/photo pages, diagnostic flag badges, damaged-page
 * handling), shows the OCR switch initialized from remembered output prefs, and offers
 * [Cancel] / [Insert] without file-name, format, paper, or persistent-bundle controls.
 */
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanLook,
} from '@genoffice/mobile-bridge/scan'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import {
  ScanCameraIcon,
  ScanDeleteIcon,
  ScanMoveNextIcon,
  ScanMovePrevIcon,
  ScanPhotoIcon,
  ScanRotateIcon,
} from '../../components/icons/scan'
import {
  ScanBookIcon,
  ScanCheckIcon,
  ScanDragHandleIcon,
  ScanEditPageIcon,
  ScanLookIcon,
  ScanMultiSelectIcon,
  ScanWarningIcon,
} from '../../components/icons/scanReview'
import { Button, IconButton, InlineNotice, StickyActions, SwitchRow, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { canShowScanHomeBookAction } from './ScanHomeStep'
import { ScanPageFlagBadge, ScanPageFlagExplainBar } from './ScanPageFlagBadge'
import './scan-review.css'
import './scan-insert.css'

export interface ScanInsertReviewStepProps {
  readonly draft: ScanDraftDetail
  readonly thumbnails: Readonly<Record<string, string>>
  readonly capability: ScanCapability | null
  readonly selectedIndex: number
  readonly ocrEnabled: boolean
  readonly ocrAllowed: boolean
  readonly ios15LatinOnly: boolean
  readonly mlKitBypassed: boolean
  readonly canScanMore: boolean
  readonly bookCameraReady?: boolean
  readonly busy?: boolean
  readonly errorKey: MobileStringKey | null
  readonly onSelectPage: (index: number) => void
  readonly onOpenPageEditor: (index: number) => void
  readonly onReorderPages: (pageIds: readonly string[]) => void
  readonly onRotatePage: (pageId: string) => void
  readonly onDeletePages: (pageIds: readonly string[]) => void
  readonly onBatchRotatePages: (pageIds: readonly string[]) => void
  readonly onBatchSetLook: (pageIds: readonly string[], look: ScanLook) => void
  readonly onScanMore: () => void
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
  readonly onChangeOcr: (enabled: boolean) => void
  readonly onCancel: () => void
  readonly onConfirmInsert: () => void
}

const LOOK_ITEMS: readonly { readonly value: ScanLook; readonly labelKey: MobileStringKey }[] = [
  { value: 'original', labelKey: 'scanLookOriginal' },
  { value: 'clear', labelKey: 'scanLookClear' },
  { value: 'gray', labelKey: 'scanLookGray' },
  { value: 'bw', labelKey: 'scanLookBw' },
]

function reorderIdList(pages: readonly ScanDraftPage[], from: number, to: number): string[] {
  const ids = pages.map((p) => p.id)
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return ids
  const [moved] = ids.splice(from, 1)
  if (moved !== undefined) ids.splice(to, 0, moved)
  return ids
}

export function ScanInsertReviewStep({
  draft,
  thumbnails,
  capability,
  selectedIndex,
  ocrEnabled,
  ocrAllowed,
  ios15LatinOnly,
  mlKitBypassed,
  canScanMore,
  bookCameraReady,
  busy = false,
  errorKey,
  onSelectPage,
  onOpenPageEditor,
  onReorderPages,
  onRotatePage,
  onDeletePages,
  onBatchRotatePages,
  onBatchSetLook,
  onScanMore,
  onScanBook,
  onImportPhotos,
  onChangeOcr,
  onCancel,
  onConfirmInsert,
}: ScanInsertReviewStepProps) {
  const { t } = useMobileLocale()
  const pages = draft.pages
  const safeIdx = Math.max(0, Math.min(selectedIndex, pages.length - 1))
  const hasPages = pages.length > 0
  const activePage = hasPages ? pages[safeIdx] : undefined
  const readablePages = pages.filter((p) => !p.damaged)
  const hasReadablePages = readablePages.length > 0

  const [multiSelectMode, setMultiSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set())
  const [batchLookOpen, setBatchLookOpen] = useState(false)
  const [explainedFlagPageId, setExplainedFlagPageId] = useState<string | null>(null)
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const dragFromRef = useRef<number | null>(null)

  useEffect(() => {
    const validIds = new Set(pages.map((p) => p.id))
    setSelectedIds((prev) => {
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (validIds.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
    if (pages.length === 0) {
      setMultiSelectMode(false)
      setBatchLookOpen(false)
    }
    if (explainedFlagPageId && !validIds.has(explainedFlagPageId)) {
      setExplainedFlagPageId(null)
    }
  }, [explainedFlagPageId, pages])

  const showBookAction = canShowScanHomeBookAction(capability, onScanBook, { bookCameraReady })

  const toggleMultiSelectMode = () => {
    setMultiSelectMode((prev) => {
      if (prev) {
        setSelectedIds(new Set())
        setBatchLookOpen(false)
      }
      return !prev
    })
  }

  const togglePageSelected = (pageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(pageId)) next.delete(pageId)
      else next.add(pageId)
      return next
    })
  }

  const allSelected = hasPages && selectedIds.size === pages.length
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set())
    else setSelectedIds(new Set(pages.map((p) => p.id)))
  }

  const selectedOrderedIds = pages.filter((p) => selectedIds.has(p.id)).map((p) => p.id)
  const selectedReadableIds = pages
    .filter((p) => selectedIds.has(p.id) && !p.damaged)
    .map((p) => p.id)

  const explainedPage = explainedFlagPageId
    ? pages.find((p) => p.id === explainedFlagPageId && p.flags.length > 0)
    : undefined

  const handleDragStart = (index: number, e: DragEvent<HTMLLIElement>) => {
    if (multiSelectMode || busy) {
      e.preventDefault()
      return
    }
    dragFromRef.current = index
    setDragFromIndex(index)
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(index))
    }
  }

  const handleDragOver = (index: number, e: DragEvent<HTMLLIElement>) => {
    if (dragFromRef.current === null) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    if (dragOverIndex !== index) setDragOverIndex(index)
  }

  const handleDrop = (targetIndex: number, e: DragEvent<HTMLLIElement>) => {
    e.preventDefault()
    const fromIndex = dragFromRef.current
    dragFromRef.current = null
    setDragFromIndex(null)
    setDragOverIndex(null)
    if (fromIndex === null || fromIndex === targetIndex) return
    const nextIds = reorderIdList(pages, fromIndex, targetIndex)
    onReorderPages(nextIds)
    onSelectPage(targetIndex)
  }

  const handleDragEnd = () => {
    dragFromRef.current = null
    setDragFromIndex(null)
    setDragOverIndex(null)
  }

  const moveSelectedBy = (delta: -1 | 1) => {
    const target = safeIdx + delta
    if (target < 0 || target >= pages.length) return
    const nextIds = reorderIdList(pages, safeIdx, target)
    onReorderPages(nextIds)
    onSelectPage(target)
  }

  const ocrHint = !ocrAllowed
    ? t(mlKitBypassed ? 'scanOcrHintMlKitSkipped' : 'scanOcrHintJpeg')
    : ios15LatinOnly
      ? t('scanOcrHintIos15')
      : t('scanOcrHintPdf')

  return (
    <div className="scan-review" data-testid="scan-insert-review-step">
      <section
        className="scan-pages-section"
        aria-label={t('scanPagesHeading', { n: pages.length })}
      >
        <div className="scan-pages-header">
          <div className="scan-pages-header-left">
            <h2 className="mobile-section-title">{t('scanPagesHeading', { n: pages.length })}</h2>
            {hasPages && (
              <Button
                variant="ghost"
                pressed={multiSelectMode}
                icon={<ScanMultiSelectIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={toggleMultiSelectMode}
                data-testid="scan-multiselect-toggle"
              >
                {t(multiSelectMode ? 'scanMultiSelectDone' : 'scanMultiSelect')}
              </Button>
            )}
          </div>
          <div className="scan-pages-add-actions">
            {canScanMore && (
              <Button
                variant="secondary"
                icon={<ScanCameraIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={onScanMore}
                data-testid="scan-add-more"
              >
                {t('scanAddDocument')}
              </Button>
            )}
            {showBookAction && onScanBook && (
              <Button
                variant="secondary"
                icon={<ScanBookIcon size={iconPx('s')} />}
                disabled={busy}
                onClick={onScanBook}
                data-testid="scan-add-book"
              >
                {t('scanAddBook')}
              </Button>
            )}
            <Button
              variant="ghost"
              icon={<ScanPhotoIcon size={iconPx('s')} />}
              disabled={busy}
              onClick={onImportPhotos}
              data-testid="scan-add-photos"
            >
              {t('scanAddPhotos')}
            </Button>
          </div>
        </div>

        {draft.hasDamagedPages && (
          <InlineNotice
            tone="warning"
            message={t('scanDamagedPagesNotice')}
            testId="scan-damaged-pages-notice"
          />
        )}

        <ul className="scan-thumb-list" data-testid="scan-thumb-list">
          {pages.map((page, index) => {
            const isSelected = index === safeIdx
            const isMultiSelected = selectedIds.has(page.id)
            const pageNo = index + 1
            const thumbBase64 = thumbnails[page.id]
            const itemClasses = ['scan-thumb-item']
            if (dragFromIndex === index) itemClasses.push('is-dragging')
            if (dragOverIndex === index && dragFromIndex !== index) {
              itemClasses.push('is-drop-target')
            }

            return (
              <li
                key={page.id}
                className={itemClasses.join(' ')}
                draggable={!multiSelectMode && !busy}
                onDragStart={(e) => handleDragStart(index, e)}
                onDragOver={(e) => handleDragOver(index, e)}
                onDrop={(e) => handleDrop(index, e)}
                onDragEnd={handleDragEnd}
                data-testid={`scan-thumb-item-${index}`}
              >
                <button
                  type="button"
                  className="scan-thumb-btn"
                  aria-current={!multiSelectMode && isSelected ? 'true' : undefined}
                  aria-pressed={multiSelectMode ? isMultiSelected : undefined}
                  aria-label={t(
                    (multiSelectMode ? isMultiSelected : isSelected)
                      ? 'scanPageSelected'
                      : 'scanPageLabel',
                    { n: pageNo },
                  )}
                  data-damaged={page.damaged ? 'true' : undefined}
                  onClick={() => {
                    if (multiSelectMode) {
                      togglePageSelected(page.id)
                      return
                    }
                    onSelectPage(index)
                    if (!page.damaged) {
                      onOpenPageEditor(index)
                    }
                  }}
                  data-testid={`scan-thumb-${index}`}
                >
                  {multiSelectMode && (
                    <span className="scan-thumb-check" aria-hidden="true">
                      {isMultiSelected && <ScanCheckIcon size={iconPx('s')} />}
                    </span>
                  )}
                  <span className="scan-thumb-frame">
                    {page.damaged ? (
                      <span className="scan-thumb-damaged">
                        <ScanWarningIcon size={iconPx('l')} />
                        <span className="scan-thumb-damaged-label">
                          {t('scanPageDamagedLabel')}
                        </span>
                      </span>
                    ) : thumbBase64 ? (
                      <img
                        src={`data:image/jpeg;base64,${thumbBase64}`}
                        alt=""
                        className="scan-thumb-img"
                        data-rot={page.settings.rotation90}
                      />
                    ) : (
                      <span className="scan-thumb-placeholder" aria-hidden="true">
                        {pageNo}
                      </span>
                    )}
                  </span>
                  <span className="scan-thumb-caption">{t('scanPageLabel', { n: pageNo })}</span>
                  {!multiSelectMode && pages.length > 1 && (
                    <span className="scan-thumb-drag-handle" aria-hidden="true">
                      <ScanDragHandleIcon size={iconPx('s')} />
                    </span>
                  )}
                </button>

                {!multiSelectMode && !page.damaged && page.flags.length > 0 && (
                  <ScanPageFlagBadge
                    flags={page.flags}
                    pageIndex={index}
                    active={explainedFlagPageId === page.id}
                    onToggle={() =>
                      setExplainedFlagPageId((cur) => (cur === page.id ? null : page.id))
                    }
                  />
                )}
              </li>
            )
          })}
        </ul>

        {explainedPage && <ScanPageFlagExplainBar flags={explainedPage.flags} />}

        {hasPages && multiSelectMode && (
          <div className="scan-batch-bar" data-testid="scan-batch-toolbar">
            <div className="scan-batch-bar-top">
              <span className="scan-batch-count">
                {t('scanMultiSelectCount', { n: selectedOrderedIds.length })}
              </span>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={toggleSelectAll}
                data-testid="scan-batch-select-all"
              >
                {t(allSelected ? 'scanDeselectAll' : 'scanSelectAll')}
              </Button>
            </div>
            <div className="scan-batch-actions">
              <Button
                variant="secondary"
                icon={<ScanRotateIcon size={iconPx('s')} />}
                disabled={busy || selectedReadableIds.length === 0}
                onClick={() => onBatchRotatePages(selectedReadableIds)}
                data-testid="scan-batch-rotate"
              >
                {t('scanBatchRotate')}
              </Button>
              <Button
                variant="secondary"
                pressed={batchLookOpen}
                icon={<ScanLookIcon size={iconPx('s')} />}
                disabled={busy || selectedReadableIds.length === 0}
                onClick={() => setBatchLookOpen((v) => !v)}
                data-testid="scan-batch-look"
              >
                {t('scanBatchLook')}
              </Button>
              <Button
                variant="danger"
                icon={<ScanDeleteIcon size={iconPx('s')} />}
                disabled={busy || selectedOrderedIds.length === 0}
                onClick={() => {
                  onDeletePages(selectedOrderedIds)
                  setSelectedIds(new Set())
                  setBatchLookOpen(false)
                }}
                data-testid="scan-batch-delete"
              >
                {t('scanBatchDelete')}
              </Button>
            </div>
            {batchLookOpen && selectedReadableIds.length > 0 && (
              <div className="scan-batch-look-row" data-testid="scan-batch-look-options">
                {LOOK_ITEMS.map(({ value, labelKey }) => (
                  <Button
                    key={value}
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      onBatchSetLook(selectedReadableIds, value)
                      setBatchLookOpen(false)
                    }}
                    data-testid={`scan-batch-look-${value}`}
                  >
                    {t(labelKey)}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {hasPages && !multiSelectMode && activePage && (
          <div className="scan-page-toolbar" data-testid="scan-page-toolbar">
            <IconButton
              label={t('scanMovePrev')}
              disabled={busy || safeIdx <= 0}
              onClick={() => moveSelectedBy(-1)}
              icon={<ScanMovePrevIcon size={iconPx('m')} />}
              data-testid="scan-page-move-prev"
            />
            <IconButton
              label={t('scanMoveNext')}
              disabled={busy || safeIdx >= pages.length - 1}
              onClick={() => moveSelectedBy(1)}
              icon={<ScanMoveNextIcon size={iconPx('m')} />}
              data-testid="scan-page-move-next"
            />
            <IconButton
              label={t('scanEditPage')}
              disabled={busy || activePage.damaged}
              onClick={() => onOpenPageEditor(safeIdx)}
              icon={<ScanEditPageIcon size={iconPx('m')} />}
              data-testid="scan-page-edit"
            />
            <IconButton
              label={t('scanRotatePage')}
              disabled={busy || activePage.damaged}
              onClick={() => onRotatePage(activePage.id)}
              icon={<ScanRotateIcon size={iconPx('m')} />}
              data-testid="scan-page-rotate"
            />
            <IconButton
              label={t('scanDeletePage')}
              disabled={busy}
              onClick={() => onDeletePages([activePage.id])}
              icon={<ScanDeleteIcon size={iconPx('m')} />}
              data-testid="scan-page-delete"
            />
          </div>
        )}
      </section>

      <section className="scan-insert-options">
        <div className="mobile-set-card">
          <SwitchRow
            title={t('scanOcrTitle')}
            hint={ocrHint}
            checked={ocrAllowed && ocrEnabled}
            disabled={!ocrAllowed || busy}
            onChange={onChangeOcr}
            testId="scan-ocr-switch"
          />
        </div>

        <p className="scan-insert-hint" data-testid="scan-insert-page-size-hint">
          {t('scanInsertPageSizeHint')}
        </p>

        {errorKey && (
          <InlineNotice tone="warning" message={t(errorKey)} testId="scan-review-error" />
        )}
      </section>

      <StickyActions testId="scan-insert-actions">
        <Button variant="secondary" onClick={onCancel} data-testid="scan-insert-cancel">
          {t('scanNoticeCancel')}
        </Button>
        <Button
          variant="primary"
          disabled={busy || !hasReadablePages}
          onClick={onConfirmInsert}
          data-testid="scan-insert-confirm"
        >
          {t('scanInsertAction')}
        </Button>
      </StickyActions>
    </div>
  )
}
