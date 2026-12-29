// "Handwriting recognition": asked once, before the model is fetched and before Google's engine
// reads anything. Closing it leaves a download running; closing it before is the refusal.
import './words.css'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Sheet } from '../../../../../components/Sheet'
import { Button, LinearProgress, SwitchRow } from '../../../../../ds'
import type { PdfFeatureContext } from '../../../edit/types'
import { WHY_KEYS, type WritingModel } from './writingModel'

export function WritingModelSheet({
  open,
  model,
  t,
  showToast,
  onReady,
  onClose,
}: {
  readonly open: boolean
  readonly model: WritingModel
  readonly t: PdfFeatureContext['t']
  readonly showToast: (input: { message: string; tone?: 'info' | 'error' }) => void
  /** The model came while the sheet was open: what it was asked for goes on. */
  readonly onReady: () => void
  readonly onClose: () => void
}) {
  const { phase, why, usesMlKit } = useSyncExternalStore(model.subscribe, model.getView)
  const [wifiOnly, setWifiOnly] = useState(true)
  useEffect(() => (open ? model.watch() : undefined), [open, model])
  useEffect(() => {
    if (open && phase === 'ready') onReady()
  }, [open, phase, onReady])
  const getting = phase === 'getting'
  return (
    <Sheet
      open={open}
      title={t('pdfWordsTitle')}
      closeLabel={t('pdfOcrClose')}
      onClose={onClose}
      initialDetent="auto"
      testId="pdf-words-model"
    >
      <div className="m-pdf-words">
        <p className="m-pdf-words-text">{t('pdfWordsAbout')}</p>
        <p className="m-pdf-words-text">
          {t('pdfWordsStays')} {usesMlKit && t('pdfWordsMlKit')}
        </p>
        <SwitchRow
          title={t('pdfWordsWifi')}
          checked={wifiOnly}
          disabled={getting}
          onChange={setWifiOnly}
          testId="pdf-words-wifi"
        />
        {why && !getting && (
          <p className="m-pdf-words-problem" role="alert">
            {t(WHY_KEYS[why])}
          </p>
        )}
        {getting && (
          <div className="m-pdf-words-getting" role="status">
            <LinearProgress label={t('pdfWordsGetting')} />
            <p className="m-pdf-words-note">{t('pdfWordsGettingOn')}</p>
          </div>
        )}
        <Button
          variant="primary"
          wide
          busy={getting}
          busyLabel={t('pdfWordsGetting')}
          onClick={() =>
            void model.download(wifiOnly, (key, isError) =>
              showToast({ message: t(key), ...(isError && { tone: 'error' as const }) }),
            )
          }
          data-testid="pdf-words-get"
        >
          {t('pdfWordsGet')}
        </Button>
      </div>
    </Sheet>
  )
}
