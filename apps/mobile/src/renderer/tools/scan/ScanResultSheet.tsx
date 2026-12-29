/**
 * The finished file (spec section 6.6).
 *
 * One file (PDF / single JPEG / .txt / .md): [Save copy] first, then [Share] and [Open].
 * Several JPEGs: all in one ZIP, then a row for each. Below both: [Copy all text], [Ask AI]
 * (when AI is on, the file is a PDF or text and its editor is on) and [Scan more].
 */
import { IconFolderOpen, IconSave, IconShare } from '../../components/MobileIcons'
import { ScanCameraIcon, ScanDocumentIcon } from '../../components/icons/scan'
import { ScanAskAiIcon, ScanCopyTextIcon } from '../../components/icons/scanOutput'
import { Sheet } from '../../components/Sheet'
import { Button, IconButton, ListRow, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { formatBytes } from '../flow/format'
import { pageCountText } from './ScanScreen'
import type { ScanResultFile } from './scanEngine'
import './scan-home.css'
import './scan-output.css'

export interface ScanResultSheetProps {
  readonly files: readonly ScanResultFile[]
  /** Picture of the first page. */
  readonly thumbBase64?: string
  readonly pageCount: number
  /** Saved or shared: the hint that it is not kept yet goes away. */
  readonly kept: boolean
  readonly busy: boolean
  readonly canScanMore: boolean
  readonly canOpen: (file: ScanResultFile) => boolean
  readonly canCopyText?: boolean
  readonly canAskAi?: boolean
  readonly onOpen: (index: number) => void
  readonly onShare: (index: number) => void
  readonly onSave: (index: number) => void
  readonly onZipShare: () => void
  readonly onZipSave: () => void
  readonly onCopyAllText?: () => void
  readonly onAskAi?: (index: number) => void
  readonly onScanMore: () => void
  readonly onClose: () => void
}

export function ScanResultSheet({
  files,
  thumbBase64,
  pageCount,
  kept,
  busy,
  canScanMore,
  canOpen,
  canCopyText = false,
  canAskAi = false,
  onOpen,
  onShare,
  onSave,
  onZipShare,
  onZipSave,
  onCopyAllText,
  onAskAi,
  onScanMore,
  onClose,
}: ScanResultSheetProps) {
  const { t, lang } = useMobileLocale()
  const single = files.length === 1
  const showCopy = canCopyText && Boolean(onCopyAllText)
  const showAskAi = single && canAskAi && Boolean(onAskAi)

  const totalBytes = files.reduce((sum, f) => sum + (f.sizeBytes ?? f.bytes.length), 0)
  const details = [...(single ? [pageCountText(t, pageCount)] : []), formatBytes(totalBytes, lang)]

  return (
    <Sheet
      open
      title={t('scanResultTitle')}
      closeLabel={t('scanClose')}
      onClose={onClose}
      initialDetent={single ? 'auto' : 'large'}
      testId="scan-result-sheet"
    >
      <div className="scan-result" aria-busy={busy ? 'true' : undefined}>
        <div className="scan-result-file" role="status">
          <span className="scan-draft-thumb" aria-hidden="true">
            {thumbBase64 ? (
              <img src={`data:image/jpeg;base64,${thumbBase64}`} alt="" />
            ) : (
              <ScanDocumentIcon size={iconPx('m')} />
            )}
          </span>
          <span className="ds-row-text">
            <span className="scan-result-name" data-testid="scan-result-name">
              {single ? files[0]!.name : t('scanResultDoneMany', { n: files.length })}
            </span>
            <span className="ds-row-hint" data-testid="scan-result-size">
              {details.join(' · ')}
            </span>
          </span>
        </div>

        {!kept && (
          <p className="scan-result-hint" data-testid="scan-result-keep">
            {t('scanResultKeep')}
          </p>
        )}

        <Button
          variant="primary"
          wide
          icon={<IconSave size={iconPx('m')} />}
          disabled={busy}
          onClick={single ? () => onSave(0) : onZipSave}
          data-testid={single ? 'scan-result-save' : 'scan-result-zip-save'}
        >
          {t(single ? 'scanSaveCopy' : 'scanZipSaveAll')}
        </Button>
        <div className="scan-result-pair">
          <Button
            wide
            icon={<IconShare size={iconPx('m')} />}
            disabled={busy}
            onClick={single ? () => onShare(0) : onZipShare}
            data-testid={single ? 'scan-result-share' : 'scan-result-zip-share'}
          >
            {t(single ? 'scanShare' : 'scanZipShareAll')}
          </Button>
          {single && canOpen(files[0]!) && (
            <Button
              wide
              icon={<IconFolderOpen size={iconPx('m')} />}
              disabled={busy}
              onClick={() => onOpen(0)}
              data-testid="scan-result-open"
            >
              {t('scanOpen')}
            </Button>
          )}
        </div>

        {!single && (
          <ul className="scan-list">
            {files.map((file, index) => {
              const nameId = `scan-result-row-${index}`
              return (
                <li
                  key={`${index}-${file.name}`}
                  className="scan-draft"
                  data-testid="scan-result-row"
                >
                  <div className="ds-list-row ds-list-row-two">
                    <span className="ds-row-text">
                      <span id={nameId} className="ds-list-row-title">
                        {file.name}
                      </span>
                      <span className="ds-row-hint">
                        {formatBytes(file.sizeBytes ?? file.bytes.length, lang)}
                      </span>
                    </span>
                  </div>
                  {canOpen(file) && (
                    <IconButton
                      label={t('scanOpen')}
                      aria-describedby={nameId}
                      disabled={busy}
                      onClick={() => onOpen(index)}
                      icon={<IconFolderOpen size={iconPx('m')} />}
                    />
                  )}
                  <IconButton
                    label={t('scanShare')}
                    aria-describedby={nameId}
                    disabled={busy}
                    onClick={() => onShare(index)}
                    icon={<IconShare size={iconPx('m')} />}
                  />
                  <IconButton
                    label={t('scanSaveCopy')}
                    aria-describedby={nameId}
                    disabled={busy}
                    onClick={() => onSave(index)}
                    icon={<IconSave size={iconPx('m')} />}
                  />
                </li>
              )
            })}
          </ul>
        )}

        {(showCopy || showAskAi || canScanMore) && (
          <div className="scan-list">
            {showCopy && onCopyAllText && (
              <ListRow
                leading={<ScanCopyTextIcon size={iconPx('m')} />}
                title={t('scanCopyAllText')}
                disabled={busy}
                onPress={onCopyAllText}
                testId="scan-result-copy-text"
              />
            )}
            {showAskAi && onAskAi && (
              <ListRow
                leading={<ScanAskAiIcon size={iconPx('m')} />}
                title={t('scanAskAi')}
                disabled={busy}
                onPress={() => onAskAi(0)}
                testId="scan-result-ask-ai"
              />
            )}
            {canScanMore && (
              <ListRow
                leading={<ScanCameraIcon size={iconPx('m')} />}
                title={t('scanAddMore')}
                disabled={busy}
                onPress={onScanMore}
                testId="scan-result-scan-more"
              />
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}
