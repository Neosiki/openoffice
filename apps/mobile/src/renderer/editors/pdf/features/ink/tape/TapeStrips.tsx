// The strips of tape on one page, over everything else on it: the ones laid since the last save and
// the ones of the file (savedTapes.ts). While reading, a press lifts a strip and another lays it
// back; while editing they take no presses, the tool's own surface does (TapeLayLayer.tsx).
import './tape.css'
import { Fragment } from 'react'
import { pdfRectToCss } from '../../../../../../../../pdf/src/renderer/annotations'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { PdfRect } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import type { InkStrokeItem } from '../layer'
import { isLifted, tapeKey, type LiftedTape } from './tapeModel'

/** The strip's box in PDF user space: the lower left corner comes first, the upper right third. */
export const stripRect = ({ points }: Pick<InkStrokeItem, 'points'>): PdfRect => [
  points[0]!,
  points[1]!,
  points[4]!,
  points[5]!,
]

export interface TapeStripsProps {
  readonly page: PdfFeaturePage
  readonly strips: readonly InkStrokeItem[]
  readonly lifted: LiftedTape
  readonly t: PdfFeatureContext['t']
  /** Presses lift and lay back; left out while editing. */
  readonly onToggle?: (key: string) => void
  /** The strip picked with [Tape] (`InkStrokeItem.key`). */
  readonly picked?: string | null
  /** The frame and handles of the lasso or of a picture lie over the strips. */
  readonly low?: boolean
}

export function TapeStrips({ page, strips, lifted, t, onToggle, picked, low }: TapeStripsProps) {
  return strips.map((strip, i) => {
    const key = tapeKey(strip)
    const up = isLifted(lifted, key)
    const color = cssRgb(strip.color)
    const box = pdfRectToCss(page.geom, stripRect(strip), page.scale)
    const look = {
      className: 'm-pdf-tape m-pdf-doc-colors',
      style: { ...box, ...(up ? { borderColor: color } : { background: color }) },
      'data-lifted': up || undefined,
      'data-testid': 'pdf-tape',
    }
    return onToggle ? (
      <button
        key={strip.key}
        type="button"
        {...look}
        aria-label={t('pdfTapeStrip', { n: i + 1 })}
        aria-pressed={up}
        onClick={() => onToggle(key)}
      />
    ) : (
      <Fragment key={strip.key}>
        <span {...look} data-low={low || undefined} />
        {strip.key === picked && (
          // beside the strip: on dark paper that one is turned dark, and its frame is not
          <span className="m-pdf-tape-ring" style={box} data-testid="pdf-tape-ring" />
        )}
      </Fragment>
    )
  })
}
