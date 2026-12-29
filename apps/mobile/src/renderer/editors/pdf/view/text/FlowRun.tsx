// One text of the page with what is marked in it: bold and italic letters, footnote numbers,
// links, what was searched for and what is being read aloud.
import { memo, type ReactNode } from 'react'
import type { CoveredSpan, FlowText } from '../../flow'

export interface MarkedRange {
  readonly start: number
  readonly end: number
}

export interface FlowLink extends MarkedRange {
  readonly url: string | null
  readonly dest: unknown
}

export interface FlowRunProps {
  /** Its name on the page (`flowTexts`). */
  readonly name: string
  readonly source: FlowText
  readonly hits?: readonly (MarkedRange & { readonly active: boolean })[]
  readonly links?: readonly FlowLink[]
  readonly spoken?: MarkedRange | null
  readonly onLink: (link: FlowLink) => void
  /** What lies under tape (features/ink/tape). */
  readonly tapes?: readonly CoveredSpan[]
  /** The strip's own color and name, for a span of `tapes`. */
  readonly tapeLook?: (span: CoveredSpan) => { readonly color: string; readonly name: string }
  readonly onTape?: (key: string) => void
}

const within = (range: MarkedRange, at: number) => range.start <= at && at < range.end

export const FlowRun = memo(function FlowRun({
  name,
  source,
  hits = [],
  links = [],
  spoken,
  onLink,
  tapes = [],
  tapeLook,
  onTape,
}: FlowRunProps) {
  const { text, marks = [], notes = [] } = source
  const ranges: readonly MarkedRange[] = [
    ...marks,
    ...hits,
    ...links,
    ...tapes,
    ...(spoken ? [spoken] : []),
  ]
  const cuts = [
    ...new Set([
      0,
      text.length,
      ...ranges.flatMap(({ start, end }) => [start, end]),
      ...notes.map(({ at }) => at),
    ]),
  ]
    .filter((at) => at >= 0 && at <= text.length)
    .sort((a, b) => a - b)

  const piece = (from: number, to: number): ReactNode => {
    const mark = marks.find((m) => within(m, from))
    const hit = hits.filter((h) => within(h, from))
    let out: ReactNode = text.slice(from, to)
    if (mark?.italic) out = <em>{out}</em>
    if (mark?.bold) out = <strong>{out}</strong>
    if (hit.length > 0) {
      const active = hit.some((h) => h.active)
      out = (
        <mark
          className="m-pdf-flow-hit"
          data-active={active || undefined}
          data-testid={active ? 'pdf-flow-hit-active' : 'pdf-flow-hit'}
        >
          {out}
        </mark>
      )
    }
    if (spoken && within(spoken, from)) {
      out = (
        <span className="m-pdf-flow-spoken" data-testid="pdf-flow-spoken">
          {out}
        </span>
      )
    }
    return <span key={from}>{out}</span>
  }
  const pieces = (from: number, to: number): ReactNode[] =>
    cuts.flatMap((at, i) => {
      const note = notes.filter((n) => n.at === at && at > from && at <= to)
      return [
        ...note.map((n) => (
          <sup key={`n${at}`} data-note-number="">
            {n.marker}
          </sup>
        )),
        ...(at >= from && at < to ? [piece(at, cuts[i + 1]!)] : []),
      ]
    })

  /** The strip in the place of its words. They keep their room, and nothing reads them out. */
  const tape = (span: CoveredSpan): ReactNode => {
    const { key, up } = span.strip
    const { color, name: label } = tapeLook!(span)
    const words = pieces(span.start, span.end)
    return (
      <span
        key={`t${span.start}`}
        className="m-pdf-flow-tape"
        role="button"
        tabIndex={0}
        style={up ? { borderColor: color } : { background: color }}
        data-lifted={up || undefined}
        aria-pressed={up}
        aria-label={up ? undefined : label}
        onClick={() => onTape?.(key)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          onTape?.(key)
        }}
        data-testid="pdf-flow-tape"
      >
        {up ? words : <span aria-hidden="true">{words}</span>}
      </span>
    )
  }
  const plain = (from: number, to: number): ReactNode[] => {
    const list: ReactNode[] = []
    let start = from
    for (const span of tapes) {
      if (span.start < start || span.end > to) continue
      list.push(...pieces(start, span.start), tape(span))
      start = span.end
    }
    return [...list, ...pieces(start, to)]
  }

  const out: ReactNode[] = []
  let at = 0
  for (const link of [...links].sort((a, b) => a.start - b.start)) {
    // a strip over a link, or a part of it, is what a press is for
    if (link.start < at || tapes.some((t) => t.start < link.end && t.end > link.start)) continue
    out.push(...plain(at, link.start))
    out.push(
      <a
        key={`l${link.start}`}
        href={link.url ?? '#'}
        className="m-pdf-flow-link"
        onClick={(e) => {
          // the web view itself never goes anywhere
          e.preventDefault()
          onLink(link)
        }}
      >
        {pieces(link.start, link.end)}
      </a>,
    )
    at = link.end
  }
  out.push(...plain(at, text.length))
  return (
    <span className="m-pdf-flow-run" data-text={name}>
      {out}
    </span>
  )
})
