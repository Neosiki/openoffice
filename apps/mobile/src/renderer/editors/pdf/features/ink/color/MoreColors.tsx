// "More colors": what [+] of a color row opens in the place of its window (approved layout of the
// study tools, picture 5): 36 colors and the ones picked last. A pick is kept where the row keeps
// its color and the table stays open, so colors can be tried; Back returns to the window.
import './moreColors.css'
import { useState } from 'react'
import { IconBack } from '../../../../../components/MobileIcons'
import { IconButton, iconPx, Swatch } from '../../../../../ds'
import type { Params } from '@genoffice/i18n'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { MobileStringKey } from '../../../../../i18n/strings'
import { useBackLayer } from '../../../../../shell/backStack'
import type { Rgb } from '../../draw/drawGeometry'
import { colorName, loadRecentColors, MORE_COLORS, rememberColor, sameInk } from './colorTable'
import { IconMoreColors } from './icons'

type T = (key: MobileStringKey, params?: Params) => string

export interface MoreColorsProps {
  readonly t: T
  /** The color now; null when what is picked has several. */
  readonly color: Rgb | null
  /** Where a pick is kept, in words (a pen slot); left out where that is plain. */
  readonly hint?: string
  onPick(color: Rgb): void
  onBack(): void
}

export function MoreColors({ t, color, hint, onPick, onBack }: MoreColorsProps) {
  useBackLayer(true, onBack)
  // the row does not reorder under the finger: it is read once
  const [recent] = useState(loadRecentColors)
  const pick = (next: Rgb) => {
    rememberColor(next)
    onPick([...next])
  }
  const swatches = (colors: readonly Rgb[], id: string) =>
    colors.map((c, i) => (
      <Swatch
        key={i}
        color={cssRgb(c)}
        label={colorName(t, c)}
        selected={color !== null && sameInk(color, c)}
        onSelect={() => pick(c)}
        testId={`pdf-more-colors-${id}-${i}`}
      />
    ))
  return (
    <div
      className="m-pdf-more-colors"
      role="group"
      aria-label={t('pdfPensMoreColors')}
      data-testid="pdf-more-colors"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-more-colors-title">
          <IconButton
            label={t('pdfTextBack')}
            icon={<IconBack size={iconPx('m')} />}
            onClick={onBack}
            data-testid="pdf-more-colors-back"
          />
          <span className="m-pdf-ink-window-title">{t('pdfPensMoreColors')}</span>
        </span>
        {hint && <span className="m-pdf-ink-window-hint">{hint}</span>}
      </div>
      <div className="m-pdf-more-colors-table">{swatches(MORE_COLORS, 'table')}</div>
      {recent.length > 0 && (
        <>
          <span className="m-pdf-ink-label">{t('pdfPensRecentColors')}</span>
          <div
            className="m-pdf-more-colors-table"
            role="group"
            aria-label={t('pdfPensRecentColors')}
          >
            {swatches(recent, 'recent')}
          </div>
        </>
      )}
    </div>
  )
}

export interface MoreColorsButtonProps {
  readonly t: T
  /** The color now when it is none of the row's own: shown beside [+], chosen. */
  readonly other: Rgb | null
  onOpen(): void
}

/** The end of a color row: the chosen color the row does not have, and [+]. */
export function MoreColorsButton({ t, other, onOpen }: MoreColorsButtonProps) {
  return (
    <>
      {other && (
        <Swatch
          color={cssRgb(other)}
          label={colorName(t, other)}
          selected
          onSelect={onOpen}
          testId="pdf-more-colors-other"
        />
      )}
      <button
        type="button"
        className="m-pdf-more-colors-open"
        aria-label={t('pdfPensMoreColors')}
        title={t('pdfPensMoreColors')}
        onClick={onOpen}
        data-testid="pdf-more-colors-open"
      >
        <span className="m-pdf-more-colors-plus">
          <IconMoreColors size={iconPx('m')} />
        </span>
      </button>
    </>
  )
}
