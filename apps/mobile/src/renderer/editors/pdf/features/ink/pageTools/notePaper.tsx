// The choices of a note page (approved layout of the study tools, picture 5): eight papers as small
// pages, the spacing of their lines and their color, and the last ones picked on this device.
import type { ReactNode } from 'react'
import type { MobileStringKey } from '../../../../../i18n/strings'
import type { NotePaper, NotePaperStyle } from '../../../../../../../../pdf/src/shared/ipc'
import { NOTE_PAPER_KEY } from './marginPlan'

export type PaperSpacing = 'narrow' | 'medium' | 'wide'
export type PaperTone = 'white' | 'cream'

export interface PaperChoice {
  readonly paper: NotePaper
  readonly spacing: PaperSpacing
  readonly tone: PaperTone
}

/** The style as the request carries it: what is medium or white is left out. */
export function paperStyleOf({ paper, spacing, tone }: PaperChoice): NotePaperStyle | undefined {
  const style: NotePaperStyle = {
    ...(spacing !== 'medium' && hasSpacing(paper) ? { spacing } : {}),
    ...(tone === 'cream' ? { tone } : {}),
  }
  return Object.keys(style).length > 0 ? style : undefined
}

/** Blank paper has no lines to space. */
export const hasSpacing = (paper: NotePaper): boolean => paper !== 'blank'

export const PAPERS: readonly { readonly paper: NotePaper; readonly key: MobileStringKey }[] = [
  { paper: 'blank', key: 'pdfInkPagesPaperBlank' },
  { paper: 'lined', key: 'pdfInkPagesPaperLined' },
  { paper: 'grid', key: 'pdfInkPagesPaperGrid' },
  { paper: 'dots', key: 'pdfPensPaperDots' },
  { paper: 'cornell', key: 'pdfPensPaperCornell' },
  { paper: 'staff', key: 'pdfPensPaperStaff' },
  { paper: 'checklist', key: 'pdfPensPaperChecklist' },
  { paper: 'week', key: 'pdfPensPaperWeek' },
]

const across = (ys: readonly number[], from = 6, to = 42) =>
  ys.map((y) => `M${from} ${y}H${to}`).join('')

const DOTS = [12, 22, 32, 42, 52]
  .flatMap((y) => [10, 18, 26, 34].map((x) => `M${x} ${y}h.01`))
  .join('')

const ART: Readonly<Record<NotePaper, ReactNode>> = {
  blank: null,
  lined: <path d={across([14, 22, 30, 38, 46, 54])} />,
  grid: <path d={`${across([10, 18, 26, 34, 42, 50, 58])}M12 4v58M20 4v58M28 4v58M36 4v58`} />,
  dots: <path d={DOTS} strokeWidth={2} strokeLinecap="round" />,
  cornell: <path d={`${across([12, 48])}M16 12v36${across([20, 28, 36], 20, 40)}`} />,
  staff: <path d={across([12, 15, 18, 21, 24, 38, 41, 44, 47, 50])} />,
  checklist: (
    <path
      d={[12, 24, 36, 48].map((y) => `M8 ${y}h5v5H8z`).join('') + across([15, 27, 39, 51], 18, 40)}
    />
  ),
  week: <path d={`${across([14, 24, 34, 44, 54])}M14 6v54`} />,
}

/** A paper as a small page. */
export function PaperPicture({ paper }: { readonly paper: NotePaper }) {
  return (
    <svg
      className="m-pdf-ink-pages-paper"
      viewBox="0 0 48 66"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      aria-hidden="true"
    >
      <rect x={1} y={1} width={46} height={64} rx={2} />
      <g className="m-pdf-ink-pages-paper-art">{ART[paper]}</g>
    </svg>
  )
}

// ── what this device remembers ──────────────────────────────────────────────

/** localStorage key: the spacing and the color of the paper last picked (`NOTE_PAPER_KEY`). */
export const NOTE_PAPER_STYLE_KEY = 'ieum.mobile.pdf.notePaperStyle'

/** The remembered choice; lined, medium and white the first time. */
export function loadPaperChoice(): PaperChoice {
  const read = (key: string): string | null => {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const paper = PAPERS.find((p) => p.paper === read(NOTE_PAPER_KEY))?.paper ?? 'lined'
  let style: { spacing?: unknown; tone?: unknown } = {}
  try {
    style = (JSON.parse(read(NOTE_PAPER_STYLE_KEY) ?? '{}') as typeof style | null) ?? {}
  } catch {
    // unreadable: the first values
  }
  return {
    paper,
    spacing: style.spacing === 'narrow' || style.spacing === 'wide' ? style.spacing : 'medium',
    tone: style.tone === 'cream' ? 'cream' : 'white',
  }
}

export function savePaperChoice({ paper, spacing, tone }: PaperChoice): void {
  try {
    window.localStorage.setItem(NOTE_PAPER_KEY, paper)
    window.localStorage.setItem(NOTE_PAPER_STYLE_KEY, JSON.stringify({ spacing, tone }))
  } catch {
    // storage off (private mode): the choice is just not remembered
  }
}
