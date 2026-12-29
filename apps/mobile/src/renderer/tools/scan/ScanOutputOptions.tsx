/**
 * What the file will be (spec section 6.5): its name with up to 5 recent ones, the format (4),
 * and in one list the PDF paper size (7, default A4), the picture quality (3, default original)
 * with its estimated size, and the on-device OCR switch. Paper and quality show the value they
 * have; a press opens the choice in a sheet.
 */
import type { ScanDraftPage, ScanQuality } from '@genoffice/mobile-bridge/scan'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { Chip, ChoiceGroup, ListRow, SwitchRow, type ChoiceOption } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { formatBytes } from '../flow/format'
import { SCAN_PDF_PAPERS, type ScanOutputFormat, type ScanPdfPaper } from './scanEngine'
import { resolveScanOcrSwitchState } from './scanOcrSwitch'
import { estimateScanOutputBytes } from './scanOutputPrefs'
import { ScanRowChevron } from './ScanScreen'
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

const QUALITIES: readonly { readonly value: ScanQuality; readonly labelKey: MobileStringKey }[] = [
  { value: 'original', labelKey: 'scanQualityOriginal' },
  { value: 'balanced', labelKey: 'scanQualityBalanced' },
  { value: 'compact', labelKey: 'scanQualityCompact' },
]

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
  const [choosing, setChoosing] = useState<'paper' | 'quality' | null>(null)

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

  const ocrSwitch = resolveScanOcrSwitchState({
    format,
    ocrEnabled,
    ocrAllowed,
    ios15LatinOnly,
    mlKitBypassed,
  })
  const ocrSwitchChecked = ocrSwitch.checked
  const ocrSwitchDisabled = ocrSwitch.disabled
  const ocrHint = t(ocrSwitch.hintKey)

  const showPaper = format === 'pdf'
  const showQuality = format === 'pdf' || format === 'jpeg'
  const visibleRecentNames = recentNames.slice(0, MAX_RECENT_CHIPS)

  const paperName = (value: ScanPdfPaper) => (value === 'image' ? t('scanPaperImageSize') : value)
  const paperOptions: readonly ChoiceOption<ScanPdfPaper>[] = SCAN_PDF_PAPERS.map((value) => ({
    value,
    label: paperName(value),
    testId: `scan-paper-${value}`,
  }))

  const sizeOf = (value: ScanQuality): string | null => {
    const bytes = estimateScanOutputBytes(pages, format, value, ocrSwitchChecked)
    return bytes > 0 ? t('scanSizeAbout', { size: formatBytes(bytes, lang) }) : null
  }
  const qualityOptions: readonly ChoiceOption<ScanQuality>[] = QUALITIES.map(
    ({ value, labelKey }) => ({
      value,
      label: (
        <>
          <span>{t(labelKey)}</span>
          <span className="scan-choice-detail">{sizeOf(value)}</span>
        </>
      ),
      testId: `scan-quality-${value}`,
    }),
  )
  const qualityName = t(QUALITIES.find((q) => q.value === quality)!.labelKey)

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
          <div
            className="scan-recent-names"
            role="group"
            aria-label={t('scanRecentNamesLabel')}
            data-testid="scan-recent-names"
          >
            <span className="scan-recent-names-label">{t('scanRecentNamesLabel')}</span>
            {visibleRecentNames.map((name, index) => (
              <Chip
                key={`${index}-${name}`}
                selected={false}
                disabled={busy}
                onClick={() => onPickRecentName(name)}
                data-testid={`scan-recent-name-${index}`}
              >
                <span className="scan-recent-name">{name}</span>
              </Chip>
            ))}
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

      <div className="scan-list">
        {showPaper && (
          <ListRow
            title={t('scanPaperLabel')}
            hasPopup="dialog"
            disabled={busy}
            onPress={() => setChoosing('paper')}
            trailing={
              <span className="scan-value">
                {paperName(paper)}
                <ScanRowChevron />
              </span>
            }
            testId="scan-paper-row"
          />
        )}
        {showQuality && (
          <ListRow
            title={t('scanQualityLabel')}
            hasPopup="dialog"
            disabled={busy}
            onPress={() => setChoosing('quality')}
            trailing={
              <span className="scan-value">
                {[qualityName, sizeOf(quality)].filter(Boolean).join(' · ')}
                <ScanRowChevron />
              </span>
            }
            testId="scan-quality-row"
          />
        )}
        <SwitchRow
          title={t('scanOcrTitle')}
          hint={ocrHint}
          checked={ocrSwitchChecked}
          disabled={ocrSwitchDisabled}
          onChange={onChangeOcr}
          testId="scan-ocr-switch"
        />
      </div>

      <Sheet
        open={choosing === 'paper'}
        title={t('scanPaperLabel')}
        closeLabel={t('scanClose')}
        onClose={() => setChoosing(null)}
        initialDetent="auto"
        testId="scan-paper-sheet"
      >
        <ChoiceGroup
          label={t('scanPaperLabel')}
          options={paperOptions}
          value={paper}
          onChange={(value) => {
            onChangePaper(value)
            setChoosing(null)
          }}
          tiles="list"
          activation="manual"
          testId="scan-paper-group"
        />
      </Sheet>

      <Sheet
        open={choosing === 'quality'}
        title={t('scanQualityLabel')}
        closeLabel={t('scanClose')}
        onClose={() => setChoosing(null)}
        initialDetent="auto"
        testId="scan-quality-sheet"
      >
        <ChoiceGroup
          label={t('scanQualityLabel')}
          options={qualityOptions}
          value={quality}
          onChange={(value) => {
            onChangeQuality(value)
            setChoosing(null)
          }}
          tiles="list"
          activation="manual"
          testId="scan-quality-group"
        />
      </Sheet>
    </>
  )
}
