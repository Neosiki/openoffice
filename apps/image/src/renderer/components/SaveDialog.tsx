import { useState, type ReactElement } from 'react'
import { Dropdown, useModalKeys } from '@genoffice/ui'
import type { SaveFormat } from '@genoffice/image-engine'
import { useI18n } from '../i18n/locale'
import { PanelActions, Slider } from './controls'

export interface SaveChoice {
  format: SaveFormat
  quality: number
  keepMetadata: boolean
}

export const DEFAULT_QUALITY = 92

export function SaveDialog({
  initialFormat,
  onAnswer,
}: {
  initialFormat: SaveFormat
  /** null when the dialog was closed */
  onAnswer(choice: SaveChoice | null): void
}): ReactElement {
  const { t } = useI18n()
  const [format, setFormat] = useState(initialFormat)
  const [quality, setQuality] = useState(DEFAULT_QUALITY)
  const [keepMetadata, setKeepMetadata] = useState(true)
  const modal = useModalKeys(() => onAnswer(null), { restoreFocus: true })
  return (
    <div className="im-scrim">
      <div
        {...modal}
        className="im-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('saveAs')}
        tabIndex={-1}
      >
        <h2>{t('saveAs')}</h2>
        <div className="im-field">
          <span>{t('infoFormat')}</span>
          <Dropdown<SaveFormat>
            value={format}
            ariaLabel={t('infoFormat')}
            options={[
              { value: 'png', label: t('formatPng') },
              { value: 'jpeg', label: t('formatJpeg') },
              { value: 'webp', label: t('formatWebp') },
            ]}
            onPick={setFormat}
          />
        </div>
        {format === 'jpeg' && (
          <Slider label={t('quality')} value={quality} min={10} max={100} onChange={setQuality} />
        )}
        <label className="im-check">
          <input
            type="checkbox"
            checked={!keepMetadata}
            onChange={(e) => setKeepMetadata(!e.target.checked)}
          />
          <span>
            {t('dropMetadata')}
            <small>{t('dropMetadataHint')}</small>
          </span>
        </label>
        <PanelActions>
          <button type="button" className="im-btn large" onClick={() => onAnswer(null)}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="im-btn large primary"
            onClick={() => onAnswer({ format, quality, keepMetadata })}
          >
            {t('save')}
          </button>
        </PanelActions>
      </div>
    </div>
  )
}
