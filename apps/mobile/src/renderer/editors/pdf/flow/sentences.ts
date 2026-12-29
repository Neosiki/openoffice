/**
 * A text cut into the sentences reading aloud speaks and marks one at a time.
 * Places to cut come from Intl.Segmenter where the web view has it, else from
 * punctuation; both then pass the same rules for what looks like an end of a
 * sentence and is not: "Dr.", "3.1", "4. 2", a list number, a quote the
 * sentence goes on after. Pure, no engine code.
 */
import { SENTENCE_ABBREVIATIONS } from '../../../../../../../packages/pdf-structure/src/translate/sentences'

/** `text.slice(start, end)`, without the spaces around it */
export interface TextRange {
  start: number
  end: number
}

/** marks that may follow the end of a sentence and still belong to it */
const CLOSERS = `"'”’»)\\]}）」』】〉》｣`
const QUOTED = new RegExp(`[${CLOSERS}]$`, 'u')
/** marks that open the next sentence; the web view's rules leave them with the one before */
const OPENERS = /[“‘«(（「『【〈《｢]+$/u
/** ends that need no space after them (Chinese, Japanese) */
const WIDE_END = new RegExp(`[。！？｡][${CLOSERS}]*$`, 'u')
const RULED_CUT = new RegExp(
  `(?:[.!?…‥؟۔।॥։።។]+[${CLOSERS}]*(?=\\s)|[。！？｡]+[${CLOSERS}]*)\\s*|\\n\\s*`,
  'gu',
)
const HAN_OR_KANA = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

type SegmenterMaker = new (
  locale: string | undefined,
  options: { granularity: 'sentence' },
) => { segment(text: string): Iterable<{ index: number }> }

/** Where a new sentence may start, by the web view's own rules; null when it has none */
function segmenterCuts(text: string, lang: string | undefined): number[] | null {
  const Segmenter = (Intl as { Segmenter?: SegmenterMaker }).Segmenter
  if (typeof Segmenter !== 'function') return null
  let segmenter: InstanceType<SegmenterMaker>
  try {
    segmenter = new Segmenter(lang || undefined, { granularity: 'sentence' })
  } catch {
    // not a language tag it takes
    segmenter = new Segmenter(undefined, { granularity: 'sentence' })
  }
  return [...segmenter.segment(text)].map((s) => s.index).filter((at) => at > 0)
}

const ruledCuts = (text: string): number[] =>
  [...text.matchAll(RULED_CUT)].map((m) => m.index + m[0].length)

const WORD = /[\p{L}\p{N}]/u
const LONGEST_ABBREVIATION = Math.max(...SENTENCE_ABBREVIATIONS.map((a) => a.length))

function endsWithAbbreviation(before: string): boolean {
  const tail = before.slice(-LONGEST_ABBREVIATION - 1)
  return SENTENCE_ABBREVIATIONS.some((a) =>
    [a, a[0]!.toUpperCase() + a.slice(1)].some((form) => {
      if (!tail.endsWith(form)) return false
      const prev = tail[tail.length - form.length - 1]
      return prev === undefined || !WORD.test(prev)
    }),
  )
}

/** "J. K. Rowling", "U.S. Army": single capitals with a period */
const INITIAL = /(?:^|[^\p{L}\p{N}])(?:\p{Lu}\.)+$/u
/** the whole piece so far is a number or letter of a list: "1.", "(2)", "4.2.", "가.", "a)" */
const ENUMERATOR =
  /^[([<]?(?:제\s*)?(?:\d{1,3}(?:[.-]\d{1,3})*|[가-힣]|[A-Za-z]|[ivxIVX]{1,5})[.)\]>]*$/u
/** a numbered thing followed by its name: "그림 4. 물의 순환", "Table 2. Results" */
const NUMBERED_NAME =
  /(?:그림|표|사진|도표|자료|보기|예제|문제|활동|단원|figure|fig|table|chart|chapter|section|part|step|question|example|图|圖|図|表)\s*\d+(?:[.-]\d+)*\.$/iu
/** Korean words that carry a quotation on: "…온다." 하고, 라고 */
const AFTER_QUOTE_KO = /^(?:이?라(?:고|는|며|면서)|하(?:고|며|면서)|고|며|는)(?=[\s.,])/u
/** …and the Japanese ones, set right against the closing bracket */
const AFTER_QUOTE_JA = /^[とはがをにのもでなっ]/u

/** `cut` only looks like the end of a sentence that started at `from` */
function runsOn(text: string, from: number, cut: number): boolean {
  const before = text.slice(from, cut).trimEnd()
  const gap = text.slice(from + before.length, cut)
  // the author's own line break always ends a sentence
  if (before === '' || gap.includes('\n')) return before === ''
  const after = text.slice(cut, cut + 24)
  const next = after[0] ?? ''
  if (
    QUOTED.test(before) &&
    (AFTER_QUOTE_KO.test(after) || (gap === '' && AFTER_QUOTE_JA.test(after)))
  ) {
    return true
  }
  // "온다."고, "3.1", "www.example": without a space only Chinese and Japanese start a sentence
  if (gap === '' && !WIDE_END.test(before) && !HAN_OR_KANA.test(next)) return true
  if (/^(?=\p{Script=Latin})\p{Ll}/u.test(after)) return true
  if (!before.endsWith('.')) return false
  return (
    (/\d\.$/.test(before) && /\d/.test(next)) ||
    ENUMERATOR.test(before) ||
    NUMBERED_NAME.test(before) ||
    INITIAL.test(before) ||
    endsWithAbbreviation(before)
  )
}

/**
 * The sentences of `text` in order. `lang` (a page's `FlowPage.lang`) only
 * tunes the web view's own rules. Text without any end of a sentence comes
 * back as one.
 */
export function splitSentences(text: string, lang?: string): TextRange[] {
  const out: TextRange[] = []
  let from = 0
  const close = (to: number) => {
    const piece = text.slice(from, to)
    const start = from + (piece.length - piece.trimStart().length)
    const end = from + piece.trimEnd().length
    from = to
    if (end <= start) return
    const last = out[out.length - 1]
    // a row of marks says nothing on its own: it stays with the sentence before it
    if (last && !WORD.test(piece) && !text.slice(last.end, start).includes('\n')) last.end = end
    else out.push({ start, end })
  }
  for (const at of segmenterCuts(text, lang) ?? ruledCuts(text)) {
    const cut = at - (OPENERS.exec(text.slice(from, at))?.[0].length ?? 0)
    if (cut > from && cut < text.length && !runsOn(text, from, cut)) close(cut)
  }
  close(text.length)
  return out
}
