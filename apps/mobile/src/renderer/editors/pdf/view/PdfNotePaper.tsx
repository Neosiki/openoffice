// The paper of a page added while editing (spec S11 "note pages"), before the save writes it:
// white or cream paper with the same lines and dots the save draws into the page content
// (apps/pdf/src/shared/note-paper-lines.ts), turned with the page's pending rotation.
import { memo, useMemo } from 'react'
import {
  NOTE_DOT_RADIUS,
  NOTE_PAPER_COLOR,
  NOTE_PAPER_LINE_WIDTH,
  notePaperArt,
  type NotePaperLine,
} from '../../../../../../pdf/src/shared/note-paper-lines'
import type { NotePaper, NotePaperStyle } from '../../../../../../pdf/src/shared/ipc'
import { pdfToView, type PageGeom } from '../../../../../../pdf/src/shared/page-geom'

/** Thinnest line shown (CSS px), so the paper stays visible when zoomed far out. */
const MIN_LINE_PX = 0.75

const css = (color: readonly number[]) => `rgb(${color.map((c) => Math.round(c * 255)).join(', ')})`
const STROKE = css(NOTE_PAPER_COLOR)

export interface PdfNotePaperProps {
  readonly paper: NotePaper | undefined
  readonly paperStyle?: NotePaperStyle
  /** The page geometry with its pending rotation (view/pendingPages `pendingPageGeom`). */
  readonly geom: PageGeom
  readonly scale: number
  readonly width: number
  readonly height: number
}

export const PdfNotePaper = memo(function PdfNotePaper({
  paper,
  paperStyle,
  geom,
  scale,
  width,
  height,
}: PdfNotePaperProps) {
  // the save appends the page unturned and draws the paper before any rotation is applied
  const art = useMemo(
    () => notePaperArt(paper, [0, 0, geom.pw, geom.ph], 0, paperStyle),
    [paper, paperStyle, geom.pw, geom.ph],
  )
  const drawn = (lines: readonly NotePaperLine[]) =>
    lines.map((l, k) => {
      const [ax, ay] = pdfToView(geom, l.x1, l.y1)
      const [bx, by] = pdfToView(geom, l.x2, l.y2)
      return <line key={k} x1={ax * scale} y1={ay * scale} x2={bx * scale} y2={by * scale} />
    })
  const line = Math.max(NOTE_PAPER_LINE_WIDTH * scale, MIN_LINE_PX)
  return (
    <div
      className="m-pdf-page-content m-pdf-note-paper"
      data-paper={paper ?? 'blank'}
      data-tone={paperStyle?.tone}
      data-testid="pdf-note-paper"
      style={art?.fill ? { background: css(art.fill) } : undefined}
    >
      {art && art.lines.length + art.rules.length + art.dots.length > 0 && (
        <svg width={width} height={height} aria-hidden="true">
          <g stroke={STROKE} strokeWidth={line}>
            {drawn(art.lines)}
          </g>
          {art.rules.length > 0 && (
            <g stroke={STROKE} strokeWidth={line * 2}>
              {drawn(art.rules)}
            </g>
          )}
          {art.dots.length > 0 && (
            // one path for thousands of dots: lines of no length with round ends
            <path
              stroke={STROKE}
              strokeWidth={Math.max(NOTE_DOT_RADIUS * 2 * scale, MIN_LINE_PX)}
              strokeLinecap="round"
              d={art.dots
                .map(([px, py]) => {
                  const [x, y] = pdfToView(geom, px, py)
                  return `M${x * scale} ${y * scale}h0`
                })
                .join('')}
            />
          )}
        </svg>
      )}
    </div>
  )
})
