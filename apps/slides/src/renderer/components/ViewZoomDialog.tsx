/** View > Zoom: a percent of the list, a typed one, or Fit. Insert > Zoom, which links slides, is `ZoomDialog`. */
import { useState } from 'react'
import { useI18n } from '../i18n/locale'
import { VIEW_ZOOM_PERCENTS, parseZoomPercent } from '../view-zoom'
import { ZOOM_MAX, ZOOM_MIN } from '../zoom-steps'
import { DialogCard, StepField, stepNumber } from './dialog-parts'

export function ViewZoomDialog({
  zoom,
  fitted,
  onApply,
  onClose,
}: {
  zoom: number
  fitted: boolean
  /** a percent, or `fit` */
  onApply: (choice: number | 'fit') => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [fit, setFit] = useState(fitted)
  const [text, setText] = useState(() => `${Math.round(zoom * 100)}%`)
  const percent = parseZoomPercent(text, ZOOM_MIN, ZOOM_MAX)
  const pick = (next: string) => {
    setFit(false)
    setText(next)
  }
  const choice = (key: string, label: string, checked: boolean, onPick: () => void) => (
    <label key={key} className="dlg-radio">
      <input type="radio" name="view-zoom" checked={checked} onChange={onPick} />
      {label}
    </label>
  )
  return (
    <DialogCard
      title={t('ribbonGroupZoom')}
      className="view-zoom-dlg"
      okDisabled={!fit && percent === null}
      onOk={() => (fit ? onApply('fit') : percent !== null && onApply(percent))}
      onClose={onClose}
    >
      <div className="view-zoom-list" role="radiogroup" aria-label={t('ribbonGroupZoom')}>
        {choice('fit', t('ribbonZoomFit'), fit, () => setFit(true))}
        {VIEW_ZOOM_PERCENTS.map((p) =>
          choice(String(p), `${p}%`, !fit && percent === p, () => pick(`${p}%`)),
        )}
      </div>
      <StepField
        label={t('appPropsCustom')}
        value={text}
        invalid={!fit && percent === null}
        onChange={pick}
        step={(dir) => {
          const next = stepNumber(text, dir, { min: ZOOM_MIN * 100, max: ZOOM_MAX * 100 })
          return next && `${next}%`
        }}
      />
    </DialogCard>
  )
}
