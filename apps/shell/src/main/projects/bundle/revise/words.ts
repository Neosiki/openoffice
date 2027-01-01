/**
 * Which words of a text are other ones in its new version. Only those are written, so that
 * the words around them keep their look, their link and their field.
 */
import { matchWords, type Gap, type Range } from '../changed-order'

/** Changed words: where they stood in the old text, and where they stand in the new one */
export interface ChangedWords {
  start: number
  end: number
  from: number
  to: number
}

/** Knows the words of scripts that are written without blanks */
const WORDS = new Intl.Segmenter('en', { granularity: 'word' })
const CHARACTERS = new Intl.Segmenter('en', { granularity: 'grapheme' })
/** In these each code unit is a character of its own */
const IS_PLAIN = /^[\u0020-\u007e\uac00-\ud7a3]*$/

const STARTS_WITH_DIGIT = /^\p{Nd}/u
const ENDS_WITH_DIGIT = /\p{Nd}$/u
/** Between two digits they make one number, date or time of both */
const JOINS_DIGITS = /^[.,:/\-\u2013~]$/

/** The words, blanks and signs of a text; together they are the text */
export function wordsOf(text: string): string[] {
  const out: string[] = []
  // words found by a dictionary may end within a character
  const characters = IS_PLAIN.test(text)
    ? null
    : new Set(Array.from(CHARACTERS.segment(text), ({ index }) => index))
  for (const { segment, index } of WORDS.segment(text)) {
    if (characters && !characters.has(index)) {
      out.push(out.pop()! + segment)
      continue
    }
    const [number, sign] = [out.at(-2), out.at(-1)]
    const goesOn =
      number !== undefined &&
      STARTS_WITH_DIGIT.test(segment) &&
      JOINS_DIGITS.test(sign!) &&
      ENDS_WITH_DIGIT.test(number)
    if (goesOn) out.splice(-2, 2, number + sign! + segment)
    else out.push(segment)
  }
  return out
}

const IS_WORD = /[\p{L}\p{N}]/u
/** Characters that stay where they are whatever is written around them */
const STAYS = /[\t\n\ufffc]/

/** How many words to go from `at`, one way, to take a word along; 0 when there is none before `end` */
function toNextWord(words: readonly string[], at: number, end: number, step: 1 | -1): number {
  for (let n = at, count = 1; n !== end; n += step, count++) {
    if (STAYS.test(words[n]!)) return 0
    if (IS_WORD.test(words[n]!)) return count
  }
  return 0
}

const isEmpty = ({ from, to }: Range) => from === to

/** Where each word begins, and where the last one ends */
function startsOf(words: readonly string[]): number[] {
  const starts = [0]
  for (const word of words) starts.push(starts.at(-1)! + word.length)
  return starts
}

/** With the word beside it, where words only came or only went; those that touch then are one */
function widened(gaps: readonly Gap[], old: readonly string[]): Gap[] {
  const out: Gap[] = []
  gaps.forEach(({ was, now }, n) => {
    const isOneSided = isEmpty(was) || isEmpty(now)
    const back = isOneSided ? toNextWord(old, was.from - 1, (gaps[n - 1]?.was.to ?? 0) - 1, -1) : 0
    const on =
      isOneSided && !back ? toNextWord(old, was.to, gaps[n + 1]?.was.from ?? old.length, 1) : 0
    const next = {
      was: { from: was.from - back, to: was.to + on },
      now: { from: now.from - back, to: now.to + on },
    }
    const last = out.at(-1)
    if (last && last.was.to >= next.was.from) {
      last.was.to = next.was.to
      last.now.to = next.now.to
    } else {
      out.push(next)
    }
  })
  return out
}

/**
 * The changed words of a text in order; no two of them touch. `whole`: words that only came or
 * only went take the word beside them along, so that both sides have one. A person sees better
 * then what happened, and a blank does not stand alone at the edge of a run, which may drop it.
 */
export function changedWords(was: string, now: string, whole = false): ChangedWords[] {
  if (was === now) return []
  const [old, wanted] = [wordsOf(was), wordsOf(now)]
  const { gaps } = matchWords(old, wanted)
  const [starts, newStarts] = [startsOf(old), startsOf(wanted)]
  return (whole ? widened(gaps, old) : gaps).map((one) => ({
    start: starts[one.was.from]!,
    end: starts[one.was.to]!,
    from: newStarts[one.now.from]!,
    to: newStarts[one.now.to]!,
  }))
}

/** Changes this close to each other are shown to the person as one */
export function together(changes: readonly ChangedWords[], within: number): ChangedWords[] {
  const out: ChangedWords[] = []
  for (const change of changes) {
    const last = out.at(-1)
    if (last && change.start - last.end <= within) {
      last.end = change.end
      last.to = change.to
    } else {
      out.push({ ...change })
    }
  }
  return out
}
