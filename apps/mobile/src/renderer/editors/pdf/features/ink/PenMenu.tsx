// The pen menu (approved layout, picture 06): the shapes, the device switches, tremor smoothing
// and [Zoom writing]. A tablet shows it as a two-column window under the bar; a phone shows the
// same content in a sheet (InkBar.tsx decides). Every value here stays on this device.
import { ChoiceGroup, ListRow, SwitchRow, iconPx } from '../../../../ds'
import type { ReactNode } from 'react'
import type { Params } from '@genoffice/i18n'
import type { IconProps } from '../../../../components/icons/svgIcon'
import type { MobileStringKey } from '../../../../i18n/strings'
import { IconDrawArrow, IconDrawEllipse, IconDrawLine, IconDrawRect } from '../draw/icons'
import { IconInkChevron, IconInkZoomWriting } from './icons'
import { INK_SMOOTHINGS } from './prefs'
import type { InkSettings, InkShape, InkSmoothing } from './types'

type T = (key: MobileStringKey, params?: Params) => string

/** The shapes of the menu, in its order. */
export const INK_SHAPES: readonly InkShape[] = ['rect', 'ellipse', 'line', 'arrow']

const SHAPE_ENTRIES: Readonly<
  Record<InkShape, { readonly label: MobileStringKey; readonly Icon: (p: IconProps) => ReactNode }>
> = {
  rect: { label: 'pdfInkShapeRect', Icon: IconDrawRect },
  ellipse: { label: 'pdfInkShapeEllipse', Icon: IconDrawEllipse },
  line: { label: 'pdfInkShapeLine', Icon: IconDrawLine },
  arrow: { label: 'pdfInkShapeArrow', Icon: IconDrawArrow },
}

const SMOOTHING_LABELS: Readonly<Record<InkSmoothing, MobileStringKey>> = {
  low: 'pdfInkSmoothingLow',
  medium: 'pdfInkSmoothingMedium',
  high: 'pdfInkSmoothingHigh',
}

export interface PenMenuProps {
  readonly t: T
  /** The shape the pen draws now (null: strokes). */
  readonly shape: InkShape | null
  readonly settings: InkSettings
  readonly fingerDraws: boolean
  readonly fingerTapUndo: boolean
  /** Two columns (tablet window) or one (phone sheet). */
  readonly columns: 1 | 2
  onShape(shape: InkShape): void
  onSetting<K extends keyof InkSettings>(key: K, value: InkSettings[K]): void
  onFingerDraws(on: boolean): void
  onFingerTapUndo(on: boolean): void
  onZoomWriting(): void
}

export function PenMenu(props: PenMenuProps) {
  const { t, settings } = props
  const shapes = (
    <>
      <span className="m-pdf-ink-label">{t('pdfInkShapes')}</span>
      <ChoiceGroup
        label={t('pdfInkShapes')}
        tiles="quarters"
        value={props.shape}
        onChange={(shape) => props.onShape(shape)}
        options={INK_SHAPES.map((shape) => {
          const { label, Icon } = SHAPE_ENTRIES[shape]
          return {
            value: shape,
            label: t(label),
            icon: <Icon size={iconPx('m')} />,
            testId: `pdf-ink-shape-${shape}`,
          }
        })}
      />
    </>
  )
  const smoothing = (
    <>
      <span className="m-pdf-ink-label">{t('pdfInkSmoothing')}</span>
      <ChoiceGroup
        label={t('pdfInkSmoothing')}
        tiles="thirds"
        value={settings.smoothing}
        onChange={(value) => props.onSetting('smoothing', value)}
        options={INK_SMOOTHINGS.map((value) => ({
          value,
          label: t(SMOOTHING_LABELS[value]),
          testId: `pdf-ink-smoothing-${value}`,
        }))}
      />
    </>
  )
  const zoom = (
    <ListRow
      title={t('pdfInkToolZoomWriting')}
      subtitle={t('pdfInkToolZoomWritingHint')}
      leading={<IconInkZoomWriting size={iconPx('m')} />}
      trailing={<IconInkChevron size={iconPx('m')} />}
      onPress={props.onZoomWriting}
      testId="pdf-ink-zoom-writing"
    />
  )
  const switches = (
    <div className="m-pdf-ink-switches">
      <SwitchRow
        title={t('pdfInkFingerDraws')}
        hint={t('pdfInkFingerDrawsHint')}
        checked={props.fingerDraws}
        onChange={props.onFingerDraws}
        testId="pdf-ink-switch-finger"
      />
      <SwitchRow
        title={t('pdfInkShapeSnap')}
        hint={t('pdfInkShapeSnapHint')}
        checked={settings.shapeSnap}
        onChange={(on) => props.onSetting('shapeSnap', on)}
        testId="pdf-ink-switch-snap"
      />
      <SwitchRow
        title={t('pdfInkHandStraight')}
        hint={t('pdfInkHandStraightHint')}
        checked={settings.handHighlighterStraight}
        onChange={(on) => props.onSetting('handHighlighterStraight', on)}
        testId="pdf-ink-switch-straight"
      />
      <SwitchRow
        title={t('pdfInkFingerTap')}
        hint={t('pdfInkFingerTapHint')}
        checked={props.fingerTapUndo}
        onChange={props.onFingerTapUndo}
        testId="pdf-ink-switch-tap"
      />
    </div>
  )

  if (props.columns === 1) {
    return (
      <div className="m-pdf-ink-menu" data-columns="1" data-testid="pdf-ink-pen-menu-body">
        {shapes}
        {switches}
        {smoothing}
        {zoom}
      </div>
    )
  }
  return (
    <div className="m-pdf-ink-menu" data-columns="2" data-testid="pdf-ink-pen-menu-body">
      <div className="m-pdf-ink-menu-column">
        {shapes}
        {smoothing}
        {zoom}
      </div>
      <div className="m-pdf-ink-menu-column">{switches}</div>
    </div>
  )
}
