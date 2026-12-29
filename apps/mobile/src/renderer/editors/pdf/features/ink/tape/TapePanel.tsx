// The tape window (approved layout of the study tools, picture 6): [Tape] pressed again opens it to
// choose the color, to see under all the strips at once, and to take them all off.
import { Button, Swatch } from '../../../../../ds'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { PdfFeatureContext } from '../../../edit/types'
import type { Rgb } from '../../draw/drawGeometry'
import { colorName, sameInk } from '../color/colorTable'
import { TAPE_COLORS } from './tapeModel'

export interface TapeColorsProps {
  readonly t: PdfFeatureContext['t']
  readonly color: Rgb
  onColor(color: Rgb): void
}

export const TapeColors = ({ t, color, onColor }: TapeColorsProps) =>
  TAPE_COLORS.map((c, i) => (
    <Swatch
      key={i}
      color={cssRgb(c)}
      label={colorName(t, c)}
      selected={sameInk(c, color)}
      onSelect={() => onColor(c)}
      testId={`pdf-tape-color-${i}`}
    />
  ))

export interface TapePanelProps extends TapeColorsProps {
  /** Every strip of the document is lifted. */
  readonly allLifted: boolean
  readonly count: number
  onToggleAll(): void
  /** Null while the strips of the file are not read. */
  readonly onRemoveAll: (() => void) | null
}

export function TapePanel(props: TapePanelProps) {
  const { t, allLifted, count } = props
  return (
    <div
      className="m-pdf-tape-panel"
      role="group"
      aria-label={t('pdfTapeTool')}
      data-testid="pdf-tape-panel"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-ink-window-title">{t('pdfTapeTool')}</span>
        <span className="m-pdf-ink-window-hint">{t('pdfTapeHint')}</span>
      </div>
      <span className="m-pdf-ink-label">{t('pdfInkColor')}</span>
      <div className="m-pdf-ink-colors" role="group" aria-label={t('pdfInkColor')}>
        <TapeColors t={t} color={props.color} onColor={props.onColor} />
      </div>
      <div className="m-pdf-tape-panel-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={count === 0}
          onClick={props.onToggleAll}
          data-testid="pdf-tape-toggle-all"
        >
          {t(allLifted ? 'pdfTapeCoverAll' : 'pdfTapeShowAll')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={count === 0 || !props.onRemoveAll}
          onClick={() => props.onRemoveAll?.()}
          data-testid="pdf-tape-remove-all"
        >
          {t('pdfTapeRemoveAll')}
        </Button>
      </div>
    </div>
  )
}
