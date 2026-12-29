/**
 * Korean words that a source line cut in two (pdf2docx's analyze/wordwrap). The tree has them
 * whole; until it could tell, it had a space at every one of those line ends, and what was stored
 * then is found by that text: the block keys of translations and highlights are its hash, and
 * sentence ends count its characters. So a run remembers where its lines cut a word
 * (`TextRun.wordWraps`), and what is stored goes on meaning the text with the spaces, for this
 * version and for the ones before it. Pure.
 */
import { runsText } from './inline'
import type { InlineRun } from './types'

/** `runsText` with a space wherever a line cut a word: the text that stored things go by */
export function storedText(runs: readonly InlineRun[]): string {
  return runsText(
    runs.map((r) => {
      if (r.kind !== 'text' || !r.wordWraps) return r
      const cuts = [0, ...r.wordWraps, r.text.length]
      return {
        ...r,
        text: cuts
          .slice(1)
          .map((to, i) => r.text.slice(cuts[i], to))
          .join(' '),
      }
    }),
  )
}

/** where the lines cut a word, as offsets into `runsText(runs)`, ascending */
function wrapsIn(runs: readonly InlineRun[]): number[] {
  const out: number[] = []
  let at = 0
  for (const r of runs) {
    if (r.kind === 'text') for (const cut of r.wordWraps ?? []) out.push(at + cut)
    at += runsText([r]).length
  }
  return out
}

/** ends of parts of `runsText(runs)` as ends of the same parts of `storedText(runs)` */
export function toStoredEnds(runs: readonly InlineRun[], ends: readonly number[]): number[] {
  const wraps = wrapsIn(runs)
  return ends.map((end) => end + wraps.filter((at) => at < end).length)
}

/** the way back from `toStoredEnds` */
export function fromStoredEnds(runs: readonly InlineRun[], ends: readonly number[]): number[] {
  const spaces = wrapsIn(runs).map((at, i) => at + i)
  return ends.map((end) => end - spaces.filter((at) => at < end).length)
}
