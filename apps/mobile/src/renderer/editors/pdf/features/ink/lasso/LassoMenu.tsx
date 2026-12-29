// The lasso's small menu (approved layout, picture 08): [Color] · [Width] · [Copy] · [Cut] ·
// [Paste] (only when something was copied) · [Delete], over the frame (under it when the page has
// no room above). [Color] and [Width] fold out a row of choices under the buttons. With nothing
// picked it holds [Paste] alone, at the tapped spot. It floats inside the page box (out of the
// flow), so it never moves the document.
import { useRef, useState, type ReactNode } from 'react'
import { Swatch, iconPx } from '../../../../../ds'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import { useBackLayer } from '../../../../../shell/backStack'
import type { PdfFeatureContext } from '../../../edit/types'
import type { Rgb } from '../../draw/drawGeometry'
import { PAGE_MENU_WIDE_CLASS, usePageMenuPlace, type PageMenuAnchor } from '../menuPlace'
import { MoreColors, MoreColorsButton } from '../color/MoreColors'
import { INK_COLOR_LABELS, inkWidthLabel, inkWidthSamplePx } from '../PresetWindow'
import { INK_COLOR_NAMES, INK_WIDTHS, inkColor } from '../prefs'
import {
  IconLassoCopy,
  IconLassoCut,
  IconLassoDelete,
  IconLassoPaste,
  IconLassoType,
  IconLassoWidth,
} from './icons'

/** The box the menu stays clear of, the rotate handle included. */
export type LassoMenuAnchor = PageMenuAnchor

export interface LassoMenuProps {
  readonly t: PdfFeatureContext['t']
  readonly anchor: LassoMenuAnchor
  readonly pageWidth: number
  readonly pageHeight: number
  /** Something is picked: color, width, copy, cut and delete are offered. */
  readonly picked: boolean
  /** Strokes or shapes are picked (a text box has no width). */
  readonly widths: boolean
  /** The colors of what is picked, each of them once. */
  readonly colors: readonly Rgb[]
  readonly canPaste: boolean
  /** Turns the picked handwriting into text; left out when none of it is writing. */
  readonly onType?: () => void
  readonly onColor: (color: Rgb) => void
  readonly onWidth: (step: number) => void
  readonly onCopy: () => void
  readonly onCut: () => void
  readonly onPaste: () => void
  readonly onDelete: () => void
}

type Fold = 'color' | 'more' | 'width' | null

function MenuButton(props: {
  readonly label: string
  readonly icon: ReactNode
  readonly onPress: () => void
  readonly testId: string
  readonly expanded?: boolean
}) {
  return (
    <button
      type="button"
      className="m-pdf-lasso-btn"
      onClick={props.onPress}
      aria-expanded={props.expanded}
      data-testid={props.testId}
    >
      {props.icon}
      <span className="m-pdf-lasso-btn-label">{props.label}</span>
    </button>
  )
}

const sameColor = (a: readonly number[], b: readonly number[]) =>
  a.every((v, i) => Math.abs(v - (b[i] ?? -1)) < 1e-6)

/** One color, or the first two in halves. */
export function dotOf([first, second]: readonly Rgb[]): string {
  const one = cssRgb(first ?? inkColor('black'))
  return second ? `linear-gradient(to right, ${one} 50%, ${cssRgb(second)} 50%)` : one
}

export function LassoMenu(props: LassoMenuProps) {
  const { t, anchor, pageWidth, pageHeight } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const [fold, setFold] = useState<Fold>(null)
  // what is folded out goes first, then the selection (its layer lies under this one)
  useBackLayer(fold !== null, () => setFold((cur) => (cur === 'more' ? 'color' : null)))
  const color = props.colors.length === 1 ? props.colors[0]! : null

  const { picked, widths, canPaste } = props
  const { left, top, above, wide } = usePageMenuPlace(
    rootRef,
    anchor,
    { width: pageWidth, height: pageHeight },
    // its buttons and the folded row
    `${fold} ${picked} ${widths} ${canPaste} ${props.onType !== undefined}`,
    // the table of more colors is taller than the room beside most frames
    fold === 'more',
  )

  const otherColor =
    color && INK_COLOR_NAMES.every((name) => !sameColor(color, inkColor(name))) ? color : null
  const toggle = (next: Fold) => setFold((cur) => (cur === next ? null : next))
  const m = iconPx('m')
  return (
    <div
      ref={rootRef}
      className={`m-pdf-lasso-menu ${wide ? PAGE_MENU_WIDE_CLASS : ''}`}
      style={{ left, top }}
      role="toolbar"
      aria-label={t('pdfInkLassoMenu')}
      data-place={above ? 'above' : 'below'}
      data-testid="pdf-ink-lasso-menu"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="m-pdf-lasso-row">
        {props.picked && (
          <MenuButton
            label={t('pdfInkColor')}
            icon={
              <span
                className="m-pdf-lasso-color-dot"
                style={{ background: dotOf(props.colors) }}
                data-testid="pdf-ink-lasso-dot"
              />
            }
            onPress={() => toggle(fold === 'more' ? 'more' : 'color')}
            expanded={fold === 'color' || fold === 'more'}
            testId="pdf-ink-lasso-color"
          />
        )}
        {props.picked && props.widths && (
          <MenuButton
            label={t('pdfInkWidth')}
            icon={<IconLassoWidth size={m} />}
            onPress={() => toggle('width')}
            expanded={fold === 'width'}
            testId="pdf-ink-lasso-width"
          />
        )}
        {props.picked && props.onType && (
          <MenuButton
            label={t('pdfWordsToText')}
            icon={<IconLassoType size={m} />}
            onPress={props.onType}
            testId="pdf-ink-lasso-type"
          />
        )}
        {props.picked && (
          <MenuButton
            label={t('pdfInkLassoCopy')}
            icon={<IconLassoCopy size={m} />}
            onPress={props.onCopy}
            testId="pdf-ink-lasso-copy"
          />
        )}
        {props.picked && (
          <MenuButton
            label={t('pdfInkLassoCut')}
            icon={<IconLassoCut size={m} />}
            onPress={props.onCut}
            testId="pdf-ink-lasso-cut"
          />
        )}
        {props.canPaste && (
          <MenuButton
            label={t('pdfInkLassoPaste')}
            icon={<IconLassoPaste size={m} />}
            onPress={props.onPaste}
            testId="pdf-ink-lasso-paste"
          />
        )}
        {props.picked && (
          <MenuButton
            label={t('pdfInkLassoDelete')}
            icon={<IconLassoDelete size={m} />}
            onPress={props.onDelete}
            testId="pdf-ink-lasso-delete"
          />
        )}
      </div>
      {fold === 'color' && props.picked && (
        <div className="m-pdf-lasso-fold" role="group" aria-label={t('pdfInkColor')}>
          {INK_COLOR_NAMES.map((name) => (
            <Swatch
              key={name}
              color={cssRgb(inkColor(name))}
              label={t(INK_COLOR_LABELS[name])}
              selected={color !== null && sameColor(color, inkColor(name))}
              onSelect={() => props.onColor(inkColor(name))}
              testId={`pdf-ink-lasso-color-${name}`}
            />
          ))}
          <MoreColorsButton t={t} other={otherColor} onOpen={() => setFold('more')} />
        </div>
      )}
      {fold === 'more' && props.picked && (
        <div className="m-pdf-lasso-more-colors">
          <MoreColors t={t} color={color} onPick={props.onColor} onBack={() => setFold('color')} />
        </div>
      )}
      {fold === 'width' && props.picked && props.widths && (
        <div className="m-pdf-lasso-fold" role="group" aria-label={t('pdfInkWidth')}>
          {INK_WIDTHS.map((w, i) => (
            <button
              key={w}
              type="button"
              className="m-pdf-lasso-width"
              aria-label={t(inkWidthLabel(w))}
              onClick={() => props.onWidth(i)}
              data-testid={`pdf-ink-lasso-width-${i}`}
            >
              <span className="m-pdf-lasso-width-bar" style={{ height: inkWidthSamplePx(w) }} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
