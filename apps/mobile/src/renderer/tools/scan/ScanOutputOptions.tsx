/**
 * Output configuration panel for Document Scan (spec section 6.5):
 * file name input + recent name chips (up to 5), format (4), PDF paper size (7, default A4),
 * image quality (3, default original) with estimated output size, and on-device OCR switch.
 */
import type { ScanDraftPage, ScanQuality } from '@genoffice/mobile-bridge/scan'
import { Chip, ChoiceGroup, SwitchRow, type ChoiceOption } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { formatBytes } from '../flow/format'
import { SCAN_PDF_PAPERS, type ScanOutputFormat, type ScanPdfPaper } from './scanEngine'
import { estimateScanOutputBytes } from './scanOutputPrefs'
import './scan-output.css'

export interface ScanOutputOptionsProps {
  readonly pages: readonly ScanDraftPage[]
  readonly fileName: string
  readonly recentNames: readonly string[]
  readonly format: ScanOutputFormat
  readonly paper: ScanPdfPaper
  readonly quality: ScanQuality
  readonly ocrEnabled: boolean
  readonly ocrAllowed: boolean
  readonly ios15LatinOnly: boolean
  readonly mlKitBypassed: boolean
  readonly busy?: boolean
  readonly onChangeFileName: (name: string) => void
  readonly onBlurFileName?: () => void
  readonly onPickRecentName: (chipName: string) => void
  readonly onChangeFormat: (format: ScanOutputFormat) => void
  readonly onChangePaper: (paper: ScanPdfPaper) => void
  readonly onChangeQuality: (quality: ScanQuality) => void
  readonly onChangeOcr: (enabled: boolean) => void
}

const MAX_RECENT_CHIPS = 5

export function ScanOutputOptions({
  pages,
  fileName,
  recentNames,
  format,
  paper,
  quality,
  ocrEnabled,
  ocrAllowed,
  ios15LatinOnly,
  mlKitBypassed,
  busy = false,
  onChangeFileName,
  onBlurFileName,
  onPickRecentName,
  onChangeFormat,
  onChangePaper,
  onChangeQuality,
  onChangeOcr,
}: ScanOutputOptionsProps) {
  const { t, lang } = useMobileLocale()

  const formatOptions: readonly ChoiceOption<ScanOutputFormat>[] = [
    { value: 'pdf', label: t('scanFormatPdf'), testId: 'scan-format-pdf' },
    { value: 'jpeg', label: t('scanFormatJpeg'), testId: 'scan-format-jpeg' },
    {
      value: 'txt',
      label: t('scanFormatTxt'),
      disabled: !ocrAllowed,
      testId: 'scan-format-txt',
    },
    {
      value: 'md',
      label: t('scanFormatMd'),
      disabled: !ocrAllowed,
      testId: 'scan-format-md',
    },
  ]

  const paperOptions: readonly ChoiceOption<ScanPdfPaper>[] = SCAN_PDF_PAPERS.map((value) => ({
    value,
    label: value === 'image' ? t('scanPaperImageSize') : value,
    testId: `scan-paper-${value}`,
  }))

  const qualityOptions: readonly ChoiceOption<ScanQuality>[] = [
    { value: 'original', label: t('scanQualityOriginal'), testId: 'scan-quality-original' },
    { value: 'balanced', label: t('scanQualityBalanced'), testId: 'scan-quality-balanced' },
    { value: 'compact', label: t('scanQualityCompact'), testId: 'scan-quality-compact' },
  ]

  const ocrSwitchChecked =
    format === 'jpeg'
      ? false
      : format === 'txt' || format === 'md'
        ? true
        : ocrAllowed && ocrEnabled
  const ocrSwitchDisabled = !ocrAllowed || format === 'jpeg' || format === 'txt' || format === 'md'

  let ocrHint: string
  if (!ocrAllowed) {
    ocrHint = t(mlKitBypassed ? 'scanOcrHintMlKitSkipped' : 'scanOcrHintJpeg')
  } else if (format === 'jpeg') {
    ocrHint = t('scanOcrHintJpeg')
  } else if (format === 'txt' || format === 'md') {
    ocrHint = ios15LatinOnly ? t('scanOcrHintIos15') : t('scanOcrHintRequired')
  } else if (ios15LatinOnly) {
    ocrHint = t('scanOcrHintIos15')
  } else {
    ocrHint = t('scanOcrHintPdf')
  }

  const showPaper = format === 'pdf'
  const showQuality = format === 'pdf' || format === 'jpeg'
  const visibleRecentNames = recentNames.slice(0, MAX_RECENT_CHIPS)
  const estimatedBytes = showQuality
    ? estimateScanOutputBytes(pages, format, quality, ocrSwitchChecked)
    : 0

  return (
    <>
      <div className="scan-field">
        <label htmlFor="scan-file-name-input" className="scan-field-label">
          {t('scanFileNameLabel')}
        </label>
        <input
          id="scan-file-name-input"
          type="text"
          className="mobile-input scan-filename-input"
          value={fileName}
          disabled={busy}
          onChange={(e) => onChangeFileName(e.target.value)}
          onBlur={onBlurFileName}
          data-testid="scan-filename-input"
        />
        {visibleRecentNames.length > 0 && (
          <div className="scan-recent-names" data-testid="scan-recent-names">
            <span className="scan-recent-names-label">{t('scanRecentNamesLabel')}</span>
            <div className="scan-recent-names-list">
              {visibleRecentNames.map((name, index) => (
                <Chip
                  key={`${index}-${name}`}
                  selected={false}
                  disabled={busy}
                  onClick={() => onPickRecentName(name)}
                  data-testid={`scan-recent-name-${index}`}
                >
                  {name}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="scan-field">
        <span className="scan-field-label">{t('scanFormatLabel')}</span>
        <ChoiceGroup
          label={t('scanFormatLabel')}
          options={formatOptions}
          value={format}
          onChange={onChangeFormat}
          layout="grid"
          tiles="normal"
          testId="scan-format-group"
        />
      </div>

      {showPaper && (
        <div className="scan-field">
          <span className="scan-field-label">{t('scanPaperLabel')}</span>
          <ChoiceGroup
            label={t('scanPaperLabel')}
            options={paperOptions}
            value={paper}
            onChange={onChangePaper}
            layout="grid"
            tiles="narrow"
            testId="scan-paper-group"
          />
        </div>
      )}

      {showQuality && (
        <div className="scan-field">
          <span className="scan-field-label">{t('scanQualityLabel')}</span>
          <ChoiceGroup
            label={t('scanQualityLabel')}
            options={qualityOptions}
            value={quality}
            onChange={onChangeQuality}
            layout="grid"
            tiles="thirds"
            testId="scan-quality-group"
          />
          {estimatedBytes > 0 && (
            <p className="scan-quality-estimate" data-testid="scan-quality-estimate">
              {t('scanQualityEstimate', { size: formatBytes(estimatedBytes, lang) })}
            </p>
          )}
        </div>
      )}

      <div className="mobile-set-card">
        <SwitchRow
          title={t('scanOcrTitle')}
          hint={ocrHint}
          checked={ocrSwitchChecked}
          disabled={ocrSwitchDisabled}
          onChange={onChangeOcr}
          testId="scan-ocr-switch"
        />
      </div>
    </>
  )
}
