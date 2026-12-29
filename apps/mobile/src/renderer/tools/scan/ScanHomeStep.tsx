/**
 * Scan home screen (spec section 4.1, section 10):
 *   - [New scan]: Document (OS scanner), Book (gated by `canShowScanHomeBookAction` and device
 *     book availability) and Import from photos.
 *   - In-progress bundles: name, page count, last change, first page, whether it was exported.
 *     A press opens the bundle (or focuses the view that has it), the row menu deletes it.
 *   - Pages recovered after the app was closed during a scan are told above the list.
 */
import { htmlLang, type Lang } from '@genoffice/i18n'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import type {
  ScanCapability,
  ScanDraftSummary,
  ScanRecoveredPages,
} from '@genoffice/mobile-bridge/scan'
import { IconClose } from '../../components/MobileIcons'
import { ScanDeleteIcon, ScanDocumentIcon } from '../../components/icons/scan'
import { ScanMoreIcon } from '../../components/icons/scanHome'
import { ActionList, Button, IconButton, InlineNotice, Spinner, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { ConfirmDialog } from '../flow/ConfirmDialog'
import { isBookScanAvailable, type BookScanAvailabilityOptions } from './bookAvailability'
import { pageCountText } from './ScanScreen'
import { ScanSourceList } from './ScanSourceList'
import './scan-home.css'

/**
 * Single compile-time gate for the [Book] button on the scan home screen.
 * Enabled once the book camera bridge is wired so visibility follows `isBookScanAvailable`.
 */
export const SCAN_HOME_BOOK_CAMERA_READY = true

export interface ScanHomeBookGateOptions extends BookScanAvailabilityOptions {
  /** Test override for `SCAN_HOME_BOOK_CAMERA_READY`. */
  readonly bookCameraReady?: boolean
}

/**
 * Single visibility gate for the scan home [Book] button.
 * Requires the camera-wired gate, a non-null handler, and device book availability.
 */
export function canShowScanHomeBookAction(
  capability: ScanCapability | null | undefined,
  onScanBook: (() => void) | undefined,
  options?: ScanHomeBookGateOptions,
): boolean {
  const ready = options?.bookCameraReady ?? SCAN_HOME_BOOK_CAMERA_READY
  return ready && Boolean(onScanBook) && isBookScanAvailable(capability, options)
}

/** The time for today, the day for the rest of this year, the year too before that. */
export function formatDraftTime(timestamp: number, lang: Lang, now = new Date()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const at = new Date(timestamp)
  const sameYear = at.getFullYear() === now.getFullYear()
  const options: Intl.DateTimeFormatOptions =
    at.toDateString() === now.toDateString()
      ? { hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }
  try {
    return new Intl.DateTimeFormat(htmlLang(lang), options).format(at)
  } catch {
    return at.toLocaleString()
  }
}

export interface ScanHomeStepProps {
  readonly capability: ScanCapability | null
  readonly drafts: readonly ScanDraftSummary[]
  readonly loadingDrafts: boolean
  /** True on Android when the user declined Google scanner's first-use notice (spec 4.1). */
  readonly mlKitDeclined: boolean
  readonly busy?: boolean
  /** Test override passed through to `canShowScanHomeBookAction`. */
  readonly bookCameraReady?: boolean
  readonly onScanDocument: () => void
  /** Opens the book camera; hidden when omitted or unavailable via `canShowScanHomeBookAction`. */
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
  readonly onOpenDraft: (draft: ScanDraftSummary) => void
  readonly onDeleteDraft: (draft: ScanDraftSummary) => void
  /** Pages of a scan during which the app was closed; one at a time. */
  readonly recovered?: ScanRecoveredPages | null
  readonly onOpenRecovered?: (recovered: ScanRecoveredPages) => void
  readonly onDismissRecovered?: (recovered: ScanRecoveredPages) => void
}

export function ScanHomeStep({
  capability,
  drafts,
  loadingDrafts,
  mlKitDeclined,
  busy = false,
  bookCameraReady,
  onScanDocument,
  onScanBook,
  onImportPhotos,
  onOpenDraft,
  onDeleteDraft,
  recovered = null,
  onOpenRecovered,
  onDismissRecovered,
}: ScanHomeStepProps) {
  const { t, lang } = useMobileLocale()
  const [menuDraft, setMenuDraft] = useState<ScanDraftSummary | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ScanDraftSummary | null>(null)

  const showBook = canShowScanHomeBookAction(capability, onScanBook, { bookCameraReady })

  return (
    <div className="scan-home" data-testid="scan-home-step">
      {recovered && (
        <RecoveredNotice
          recovered={recovered}
          busy={busy}
          onOpen={onOpenRecovered}
          onDismiss={onDismissRecovered}
        />
      )}

      <section className="ds-settings-group" data-testid="scan-home-actions">
        <h2 className="mobile-section-heading">{t('scanHomeNewHeading')}</h2>
        <ScanSourceList
          onDocument={onScanDocument}
          onBook={showBook ? onScanBook : undefined}
          onPhotos={onImportPhotos}
          busy={busy}
        />
        {mlKitDeclined && (
          <p className="mobile-muted ds-settings-note" data-testid="scan-home-mlkit-declined-hint">
            {t('scanHomeMlKitDeclinedHint')}
          </p>
        )}
        {!loadingDrafts && drafts.length === 0 && (
          <p className="mobile-muted ds-settings-note" data-testid="scan-home-empty">
            {t('scanHomeKeepHint')}
          </p>
        )}
      </section>

      {(loadingDrafts || drafts.length > 0) && (
        <section className="ds-settings-group" data-testid="scan-home-drafts-group">
          <h2 className="mobile-section-heading">{t('scanHomeDraftsHeading')}</h2>
          {loadingDrafts && drafts.length === 0 ? (
            <div className="scan-home-loading" data-testid="scan-home-drafts-loading">
              <Spinner label={t('scanHomeDraftsHeading')} />
            </div>
          ) : (
            <ul className="scan-list" data-testid="scan-home-draft-list">
              {drafts.map((draft) => {
                const details = [
                  pageCountText(t, draft.pageCount),
                  formatDraftTime(draft.updatedAt, lang),
                ].filter(Boolean)
                return (
                  <li
                    key={draft.id}
                    className="scan-draft"
                    data-testid={`scan-draft-row-${draft.id}`}
                  >
                    <button
                      type="button"
                      className="ds-list-row ds-list-row-two"
                      disabled={busy}
                      onClick={() => onOpenDraft(draft)}
                      data-testid={`scan-draft-open-${draft.id}`}
                    >
                      <span className="scan-draft-thumb" aria-hidden="true">
                        {draft.thumbBase64 ? (
                          <img src={`data:image/jpeg;base64,${draft.thumbBase64}`} alt="" />
                        ) : (
                          <ScanDocumentIcon size={iconPx('m')} />
                        )}
                      </span>
                      <span className="ds-row-text">
                        <span className="ds-list-row-title">{draft.name}</span>
                        <span className="ds-row-hint">
                          {details.join(' · ')}
                          {draft.exportedAt !== undefined && (
                            <span data-testid={`scan-draft-exported-${draft.id}`}>
                              {` · ${t('scanHomeDraftExported')}`}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                    <IconButton
                      label={t('scanHomeDraftMenu', { name: draft.name })}
                      icon={<ScanMoreIcon size={iconPx('m')} />}
                      disabled={busy}
                      onClick={() => setMenuDraft(draft)}
                      data-testid={`scan-draft-menu-${draft.id}`}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      <Sheet
        open={menuDraft !== null}
        title={menuDraft?.name ?? ''}
        closeLabel={t('scanNoticeCancel')}
        onClose={() => setMenuDraft(null)}
        initialDetent="auto"
        testId="scan-draft-menu-sheet"
      >
        {menuDraft && (
          <ActionList
            items={[
              {
                id: 'delete',
                label: t('scanHomeDraftDelete'),
                icon: <ScanDeleteIcon size={iconPx('m')} />,
                danger: true,
                testId: 'scan-draft-menu-delete',
                onSelect: () => {
                  setMenuDraft(null)
                  setConfirmDelete(menuDraft)
                },
              },
            ]}
          />
        )}
      </Sheet>

      {confirmDelete && (
        <ConfirmDialog
          testId="scan-draft-delete-confirm"
          message={t('scanHomeDraftDeleteConfirm', { name: confirmDelete.name })}
          cancelLabel={t('scanNoticeCancel')}
          actionLabel={t('scanHomeDraftDelete')}
          danger
          onCancel={() => setConfirmDelete(null)}
          onAction={() => {
            const target = confirmDelete
            setConfirmDelete(null)
            onDeleteDraft(target)
          }}
        />
      )}
    </div>
  )
}

function RecoveredNotice({
  recovered,
  busy,
  onOpen,
  onDismiss,
}: {
  readonly recovered: ScanRecoveredPages
  readonly busy: boolean
  readonly onOpen?: (recovered: ScanRecoveredPages) => void
  readonly onDismiss?: (recovered: ScanRecoveredPages) => void
}) {
  const { t } = useMobileLocale()
  const { pages, unread, name, fromInsert, draftId } = recovered
  // the name keeps its own writing direction inside the sentence
  const words = [
    pages > 0
      ? t(fromInsert ? 'scanRecoveredInsert' : 'scanRecovered', {
          n: pages,
          name: `\u2068${name}\u2069`,
        })
      : null,
    unread > 0 ? t('scanRecoveredUnread', { n: unread }) : null,
  ].filter(Boolean)
  return (
    <div className="scan-notice">
      <InlineNotice
        message={words.join(' ')}
        testId="scan-home-recovered"
        action={
          <span className="scan-notice-actions">
            {pages > 0 && draftId && onOpen && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => onOpen(recovered)}
                data-testid="scan-home-recovered-open"
              >
                {t('scanOpen')}
              </Button>
            )}
            <IconButton
              label={t('scanClose')}
              icon={<IconClose size={iconPx('m')} />}
              onClick={() => onDismiss?.(recovered)}
              data-testid="scan-home-recovered-dismiss"
            />
          </span>
        }
      />
    </div>
  )
}
