/**
 * The book settings of the picture a page comes from: its original with the split line, and the
 * settings below or beside it. Everything is applied once, because each change makes the pages
 * again.
 */
import type {
  ScanDraftSource,
  ScanDraftSourceImage,
  ScanSourceSettings,
  ScanSplitLine,
} from '@genoffice/mobile-bridge/scan'
import { useState } from 'react'
import { Button } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { ScanBookSourceControls } from './ScanBookSourceControls'
import { ScanSourcePicture } from './ScanSourcePicture'
import { DEFAULT_SPLIT_LINE, ScanSplitLineOverlay } from './ScanSplitLineOverlay'
import './scan-book.css'

export interface ScanBookSettingsProps {
  readonly source: ScanDraftSource
  /** Numbers of the pages made from this picture. */
  readonly pageNumbers: readonly number[]
  readonly busy: boolean
  readonly loadSourceImage: (sourceId: string) => Promise<ScanDraftSourceImage>
  readonly onApply: (settings: ScanSourceSettings) => Promise<void>
  readonly onClose: () => void
}

const sameLine = (a: ScanSplitLine | null | undefined, b: ScanSplitLine | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.topX === b.topX && a.bottomX === b.bottomX)

const sameSettings = (a: ScanSourceSettings, b: ScanSourceSettings) =>
  a.kind === b.kind &&
  a.layout === b.layout &&
  a.order === b.order &&
  a.finger === b.finger &&
  sameLine(a.split, b.split)

export function ScanBookSettings({
  source,
  pageNumbers,
  busy,
  loadSourceImage,
  onApply,
  onClose,
}: ScanBookSettingsProps) {
  const { t } = useMobileLocale()
  const [settings, setSettings] = useState<ScanSourceSettings>(source.settings)
  const spread = settings.layout === 'spread'

  const apply = async () => {
    // one page has no line; a line nobody moved stays the engine's own choice
    const next = { ...settings, split: spread ? (settings.split ?? null) : null }
    if (!sameSettings(next, source.settings)) await onApply(next)
    onClose()
  }

  return (
    <ScanSourcePicture
      sourceId={source.id}
      loadSourceImage={loadSourceImage}
      label={t('scanBookTabSource')}
      onClose={onClose}
    >
      {(picture) => (
        <div className="scan-book" data-testid="scan-book-settings">
          <ScanSplitLineOverlay
            imageUrl={picture.url}
            imageWidth={picture.width}
            imageHeight={picture.height}
            split={spread ? (settings.split ?? DEFAULT_SPLIT_LINE) : null}
            disabled={busy}
            onChange={(split) => setSettings((prev) => ({ ...prev, split }))}
          />
          <div className="scan-foot scan-book-panel">
            {pageNumbers.length > 1 && (
              <p className="scan-book-scope" data-testid="scan-book-scope">
                {t('scanBookScope', { a: pageNumbers[0]!, b: pageNumbers[1]! })}
              </p>
            )}
            <ScanBookSourceControls settings={settings} disabled={busy} onChange={setSettings} />
            <div className="scan-stage-actions scan-book-actions">
              {spread && (
                <Button
                  variant="ghost"
                  disabled={
                    busy || sameLine(settings.split ?? DEFAULT_SPLIT_LINE, DEFAULT_SPLIT_LINE)
                  }
                  onClick={() => setSettings((prev) => ({ ...prev, split: DEFAULT_SPLIT_LINE }))}
                  data-testid="scan-split-reset"
                >
                  {t('scanSplitCenter')}
                </Button>
              )}
              <Button disabled={busy} onClick={onClose} data-testid="scan-book-cancel">
                {t('scanNoticeCancel')}
              </Button>
              <Button
                variant="primary"
                busy={busy}
                onClick={() => void apply()}
                data-testid="scan-book-apply"
              >
                {t('scanBookApply')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ScanSourcePicture>
  )
}
