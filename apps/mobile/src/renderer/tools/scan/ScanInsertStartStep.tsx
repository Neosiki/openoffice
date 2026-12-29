/**
 * Start screen for PDF editor "Scan to insert" (spec §3, §8).
 *
 * Offers [Document], [Book] (only when available via the shared single gate), and
 * [Import from photos]. Never displays the in-progress draft list because insert mode
 * uses an ephemeral hidden temporary draft.
 */
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'
import { useMobileLocale } from '../../i18n'
import { canShowScanHomeBookAction } from './ScanHomeStep'
import { ScanSourceList } from './ScanSourceList'
import './scan-home.css'

export interface ScanInsertStartStepProps {
  readonly capability: ScanCapability | null
  readonly mlKitDeclined: boolean
  readonly busy?: boolean
  readonly bookCameraReady?: boolean
  readonly onScanDocument: () => void
  readonly onScanBook?: () => void
  readonly onImportPhotos: () => void
}

export function ScanInsertStartStep({
  capability,
  mlKitDeclined,
  busy = false,
  bookCameraReady,
  onScanDocument,
  onScanBook,
  onImportPhotos,
}: ScanInsertStartStepProps) {
  const { t } = useMobileLocale()
  const showBook = canShowScanHomeBookAction(capability, onScanBook, { bookCameraReady })

  return (
    <div className="scan-home" data-testid="scan-insert-start-step">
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
        <p className="mobile-muted ds-settings-note" data-testid="scan-insert-start-hint">
          {t('scanInsertStartHint')}
        </p>
      </section>
    </div>
  )
}
