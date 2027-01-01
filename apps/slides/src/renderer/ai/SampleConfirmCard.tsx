/**
 * Asks the person, above the composer, whether charts or diagrams with
 * made-up example figures may go on the slides (decision 0241, PPTX side).
 * Only this card is permission: a model's text or a request field is not.
 * It reuses the edit-queue card's look; declining or closing adds nothing.
 */
import React from 'react'
import { useI18n } from '../i18n/locale'

interface Props {
  /** how many figures hold example data */
  count: number
  onDecide: (allowed: boolean) => void
}

export function SampleConfirmCard({ count, onDecide }: Props): React.JSX.Element {
  const { t } = useI18n()
  return (
    <div className="ai-queue" role="group" aria-label={t('aiSampleTitle')}>
      <div className="ai-queue-head">
        <span className="ai-queue-title">{t('aiSampleTitle')}</span>
      </div>
      <div className="ai-queue-hint">{t('aiSampleBody', { n: count })}</div>
      <div className="ai-queue-foot">
        <button className="ai-queue-discard" onClick={() => onDecide(false)}>
          {t('aiSampleDecline')}
        </button>
        <button className="ai-queue-send" onClick={() => onDecide(true)}>
          {t('aiSampleAllow')}
        </button>
      </div>
    </div>
  )
}
