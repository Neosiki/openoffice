// How reading the scanned pages looks: the one line over the pages and the first-use sheet.
// Only looks — what may be shown when is decided in ocrReader.ts and usePdfOcr.tsx.
import type { Params } from '@genoffice/i18n'
import type { ReactNode } from 'react'
import { IconClose } from '../../../components/MobileIcons'
import { Sheet } from '../../../components/Sheet'
import { Button, IconButton, iconPx, InlineNotice } from '../../../ds'
import type { MobileStringKey } from '../../../i18n/strings'
import type { OcrState } from './ocrReader'
import './pdfOcr.css'

type Translate = (key: MobileStringKey, params?: Params) => string

export interface PdfOcrNoticeProps {
  readonly state: OcrState
  readonly t: Translate
  readonly onStart: () => void
  readonly onStop: () => void
  readonly onDismiss: () => void
}

export function PdfOcrNotice({ state, t, onStart, onStop, onDismiss }: PdfOcrNoticeProps) {
  const line = (message: ReactNode, button: ReactNode, closes = true) => (
    <div className="m-pdf-ocr-notice">
      <InlineNotice
        message={message}
        action={
          <span className="m-pdf-ocr-actions">
            {button}
            {closes && (
              <IconButton
                label={t('pdfOcrClose')}
                icon={<IconClose size={iconPx('m')} />}
                onClick={onDismiss}
                data-testid="pdf-ocr-close"
              />
            )}
          </span>
        }
        testId="pdf-ocr-notice"
      />
    </div>
  )
  const start = (label: MobileStringKey) => (
    <Button variant="secondary" onClick={onStart} data-testid="pdf-ocr-start">
      {t(label)}
    </Button>
  )
  switch (state.phase) {
    case 'offer':
      return line(
        state.latinOnly ? `${t('pdfOcrOffer')} ${t('scanOcrHintIos15')}` : t('pdfOcrOffer'),
        start('pdfOcrStart'),
      )
    case 'reading':
      return line(
        state.gettingModel
          ? t('pdfOcrGettingModel')
          : state.total > 0
            ? t('pdfOcrReading', { page: state.done + 1, total: state.total })
            : t('pdfOcrPreparing'),
        <Button variant="secondary" onClick={onStop} data-testid="pdf-ocr-stop">
          {t('pdfOcrStop')}
        </Button>,
        false,
      )
    case 'stopped':
      return line(
        t('pdfOcrStopped', { done: state.done, total: state.total }),
        start('pdfOcrResume'),
      )
    case 'offline':
      return line(t('pdfToolsOcrOffline'), start('pdfOcrRetry'))
    case 'refused':
      return line(
        state.refusal === 'protected'
          ? t('pdfOcrProtected', { tool: t('pdfToolsToolDecrypt') })
          : t('pdfToolsOcrUnavailable'),
        null,
      )
    default:
      return null
  }
}

/** Android's first use: what the recognizer's maker is told (decision 0194), as in the scan tool. */
export function PdfOcrConsentSheet({
  open,
  t,
  onAnswer,
}: {
  readonly open: boolean
  readonly t: Translate
  readonly onAnswer: (agreed: boolean) => void
}) {
  return (
    <Sheet
      open={open}
      title={t('pdfOcrMenu')}
      closeLabel={t('pdfToolsCancel')}
      onClose={() => onAnswer(false)}
      initialDetent="auto"
      testId="pdf-ocr-consent"
    >
      <div className="mobile-choice-sheet">
        <p className="m-pdf-ocr-consent-text">{t('scanNoticeBody')}</p>
        <div className="mobile-row-actions">
          <Button
            variant="secondary"
            onClick={() => onAnswer(false)}
            data-testid="pdf-ocr-consent-cancel"
          >
            {t('pdfToolsCancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => onAnswer(true)}
            data-testid="pdf-ocr-consent-continue"
          >
            {t('pdfToolsContinue')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
