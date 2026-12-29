/**
 * Where an alignment changed a document (decision 0287), found again in the text an
 * editor shows. The change was made in the file and each editor splits and draws the
 * text its own way: a paragraph may come in pieces or with its neighbours, with or
 * without Markdown signs, tags and list numbers. So a place is kept as the text that
 * was written and the letters and digits on both sides of it, and found by those.
 *
 * Pure, and free of Node: the editors' windows use it.
 */

export interface AlignMark {
  /** The text that was written */
  now: string
  /** The last letters and digits before it in its paragraph (up to 24) */
  before: string
  /** The first ones after it */
  after: string
  /** Workbooks: the cell, found by its address and not by its text */
  sheet?: string
  cell?: string
}

export interface AlignMarkPlace {
  /** Which of the texts */
  index: number
  start: number
  end: number
}

/** Letters and digits kept on each side */
const CONTEXT_CHARS = 24

/** Blanks, line breaks and invisible characters: editors keep them in different ways */
const BLANKS = /[\p{Z}\p{C}]+/gu
const BLANK = /[\p{Z}\p{C}]/u
const NOT_LETTERS = /[^\p{L}\p{N}]+/gu
const LETTER = /[\p{L}\p{N}]/u
const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/

const lettersOf = (text: string): string => text.replace(NOT_LETTERS, '')
const contextBefore = (text: string): string => lettersOf(text).slice(-CONTEXT_CHARS)
const contextAfter = (text: string): string => lettersOf(text).slice(0, CONTEXT_CHARS)

/** The mark of one place in a paragraph, given as the paragraph reads after every change to it */
export function alignMarkAt(paragraph: string, start: number, end: number): AlignMark {
  return {
    now: paragraph.slice(start, end),
    before: contextBefore(paragraph.slice(0, start)),
    after: contextAfter(paragraph.slice(end)),
  }
}

/** For each character of a text that is not blank: its index, and how many letters come before it */
function walk(text: string): { at: number[]; letters: number[] } {
  const at: number[] = []
  const letters: number[] = []
  let count = 0
  let index = 0
  for (const char of text) {
    if (!BLANK.test(char)) {
      const letter = LETTER.test(char)
      for (let unit = 0; unit < char.length; unit++) {
        at.push(index + unit)
        letters.push(count)
        if (letter) count++
      }
    }
    index += char.length
  }
  return { at, letters }
}

/** How many characters at the end of `text.slice(0, end)` are the last ones of `context` */
function agreeingBefore(text: string, end: number, context: string): number {
  let n = 0
  while (n < context.length && text[end - 1 - n] === context[context.length - 1 - n]) n++
  return n
}

function agreeingAfter(text: string, start: number, context: string): number {
  let n = 0
  while (n < context.length && text[start + n] === context[n]) n++
  return n
}

/**
 * The places of `marks` in the texts an editor shows, in document order. A mark that
 * is not found gives nothing, and no mark gives more than one place.
 *
 * Within one text the letters around a place have to be those of the mark, as far as
 * both go. Past the end of the text they are looked for in its neighbours: agreement
 * there finds a paragraph the editor cut in pieces and tells equal cells apart, while
 * a difference only makes the place a poorer match (a list number is in the source
 * and not in the editor's text). The best match is served first; equal ones go to
 * equal marks in order.
 */
export function locateAlignMarks(
  texts: readonly string[],
  marks: readonly AlignMark[],
): AlignMarkPlace[] {
  // marks that read the same are one search with several places to give
  const searches = new Map<string, { now: string; before: string; after: string; left: number }>()
  for (const mark of marks) {
    const now = mark.now.replace(BLANKS, '')
    if (!now) continue
    const before = contextBefore(mark.before)
    const after = contextAfter(mark.after)
    const key = JSON.stringify([now, before, after])
    const same = searches.get(key)
    if (same) same.left++
    else searches.set(key, { now, before, after, left: 1 })
  }
  if (searches.size === 0) return []

  // the letters of all texts as one string: where each text's begin, and where lines begin and end
  const pieces: string[] = []
  const starts: number[] = []
  const edges = new Set([0])
  let length = 0
  for (const text of texts) {
    starts.push(length)
    for (const line of text.split(LINE_BREAK)) {
      const letters = lettersOf(line)
      pieces.push(letters)
      length += letters.length
      edges.add(length)
    }
  }
  starts.push(length)
  const letters = pieces.join('')
  const solid = texts.map((text) => text.replace(BLANKS, ''))
  const walked: ReturnType<typeof walk>[] = []

  const matches: {
    search: { left: number }
    place: AlignMarkPlace
    agreeing: number
    edges: number
  }[] = []
  for (const search of searches.values()) {
    const { now, before, after } = search
    const nowLetters = lettersOf(now).length
    for (let index = 0; index < texts.length; index++) {
      for (let k = solid[index]!.indexOf(now); k >= 0; k = solid[index]!.indexOf(now, k + 1)) {
        const text = texts[index]!
        const chars = (walked[index] ??= walk(text))
        const start = chars.at[k]!
        const end = chars.at[k + now.length - 1]! + 1
        const from = starts[index]! + chars.letters[k]!
        const to = from + nowLetters
        const agreeBefore = agreeingBefore(letters, from, before)
        const agreeAfter = agreeingAfter(letters, to, after)
        if (agreeBefore < Math.min(before.length, from - starts[index]!)) continue
        if (agreeAfter < Math.min(after.length, starts[index + 1]! - to)) continue
        const agreeing = agreeBefore + agreeAfter
        if (agreeing === 0 && (before || after)) continue
        // with nothing beside the mark, only the characters next to the place can tell a longer number
        if (!before && /^\d/.test(now) && /\d,?$/.test(text.slice(Math.max(0, start - 2), start)))
          continue
        if (!after && /\d$/.test(now) && /^,?\d/.test(text.slice(end, end + 2))) continue
        matches.push({
          search,
          place: { index, start, end },
          agreeing,
          // a context cut short by the paragraph's own end: does a line end there too?
          edges:
            Number(before.length < CONTEXT_CHARS && edges.has(from - before.length)) +
            Number(after.length < CONTEXT_CHARS && edges.has(to + after.length)),
        })
      }
    }
  }
  matches.sort((a, b) => b.agreeing - a.agreeing || b.edges - a.edges)

  const places: AlignMarkPlace[] = []
  const taken = new Map<number, AlignMarkPlace[]>()
  for (const { search, place } of matches) {
    if (search.left === 0) continue
    const here = taken.get(place.index) ?? []
    if (here.some((other) => place.start < other.end && other.start < place.end)) continue
    search.left--
    taken.set(place.index, here)
    here.push(place)
    places.push(place)
  }
  return places.sort((a, b) => a.index - b.index || a.start - b.start)
}
