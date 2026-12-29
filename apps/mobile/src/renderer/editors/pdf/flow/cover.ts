/**
 * The letters of a page's text that lie under something put over the page (strips of tape). Pure,
 * no engine code.
 */
import { lettersUnder } from './hitRanges'
import { flowTexts } from './texts'
import type { FlowBox, FlowPage } from './types'

export interface CoverStrip {
  readonly key: string
  readonly box: Readonly<FlowBox>
  /** Lifted: what is under it shows. */
  readonly up: boolean
}

export interface CoveredSpan {
  readonly start: number
  readonly end: number
  /** The strip that is seen there. */
  readonly strip: CoverStrip
}

/**
 * By the name of the text (`flowTexts`): stretches that do not overlap, in order. Where strips lie
 * over each other one that is not lifted counts, or the uppermost.
 */
export function coveredSpans(
  page: FlowPage,
  strips: readonly CoverStrip[],
): ReadonlyMap<string, readonly CoveredSpan[]> {
  const out = new Map<string, CoveredSpan[]>()
  if (strips.length === 0) return out
  for (const { key, source } of flowTexts(page)) {
    /** The strip over each letter. */
    const over = new Map<number, CoverStrip>()
    for (const strip of strips) {
      for (const [start, end] of lettersUnder(source, strip.box)) {
        for (let at = start; at < end; at++) {
          const other = over.get(at)
          if (!other || other.up || !strip.up) over.set(at, strip)
        }
      }
    }
    if (over.size === 0) continue
    const spans: CoveredSpan[] = []
    let end = 0
    for (const at of [...over.keys()].sort((a, b) => a - b)) {
      const strip = over.get(at)!
      const last = spans[spans.length - 1]
      // the space between two lines under one strip has no place of its own
      if (last?.strip === strip && source.text.slice(end, at).trim() === '') {
        spans[spans.length - 1] = { ...last, end: at + 1 }
      } else spans.push({ start: at, end: at + 1, strip })
      end = at + 1
    }
    // a strip a little wider than its words does not take the space beside them
    const bare = spans.flatMap(({ start, end, strip }) => {
      const words = source.text.slice(start, end)
      const from = start + words.length - words.trimStart().length
      return words.trim() ? [{ start: from, end: from + words.trim().length, strip }] : []
    })
    if (bare.length > 0) out.set(key, bare)
  }
  return out
}

/** `text.slice(start, end)` without what is covered; a gap where something was left out. */
export function uncoveredText(
  text: string,
  start: number,
  end: number,
  spans: readonly CoveredSpan[] = [],
): string {
  let out = ''
  let from = start
  for (const span of spans) {
    if (span.strip.up || span.end <= from || span.start >= end) continue
    out += `${text.slice(from, Math.max(from, span.start))} `
    from = span.end
  }
  return from < end ? out + text.slice(from, end) : out
}
