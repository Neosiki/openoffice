/**
 * What in a Markdown source is not text: addresses and tags, which are never touched, and
 * code. A place is a stretch of the source; the walk goes through it once.
 */

export interface Stretch {
  start: number
  end: number
}

export interface MarkdownMarks {
  /** link destinations, picture paths, bare addresses and tags; in order, never overlapping */
  masked: Stretch[]
  /** fenced and inline code, comments, scripts, styles, and the notes that links name */
  code: Stretch[]
}

const FENCE = /[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}(?=[^`\n\r]*(?:[\r\n]|$))|~{3,})/y
/** Lines that are no paragraph with the one after them, and lines that begin one of their own */
const ALONE = /[ \t>]*(?:#{1,6}[ \t]|\|)/y
const BEGINS = /[ \t>]*(?:#{1,6}[ \t]|\||[-*+][ \t]|\d{1,9}[.)][ \t]|$)/my
const QUOTED = /[ \t]*>/y
const DEFINITION = /[ \t>]*\[(?!\^)(?:[^\]\\\r\n]|\\.){1,999}\]:[ \t]*(<[^<>\r\n]*>|[^\s<]\S*)/y
const CODE_IN_LABEL = /(`+)[^`]+\1(?=[^\]]*\]:)/g
const ADDRESS = /<(?:[A-Za-z][A-Za-z\d+.-]{1,31}:[^\s<>]*|[^\s<>@]{1,64}@[^\s<>@]{1,255})>/y
const BARE_EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/y
const BARE_ADDRESS = /(?:https?:\/\/|ftp:\/\/|www\.|mailto:)(?=[^\s<>])/iy
const TAG_NAME = /<\/?([A-Za-z][\w:-]*)(?=[\s/>])/y
const NOTE = /\[\[([^[\]|\r\n]{1,999})(?:\|[^[\]\r\n]{0,999})?\]\]/y
const DESTINATION = /\([ \t]*(?:\r?\n)?[ \t]*(?:<([^<>\r\n]*)>|(?=[^\s<]))/y
const TITLE_AND_END =
  /(?:\s+(?:"(?:[^"\\]|\\.){0,999}"|'(?:[^'\\]|\\.){0,999}'|\((?:[^()\\]|\\.){0,999}\)))?\s*\)/y
/** a path that other programs take for one although there are spaces in it */
const LOOSE_PATH = /[/\\]|\.[A-Za-z\d]{1,5}$/
const MAX_TITLE = 1000
const TITLE_AT_END = /\s(?:"[^"]*"|'[^']*')\s*$/
const BLANK = ' \t\f\v\u00a0'
/** Brackets in one another in a destination; more than this are none */
const MAX_BRACKETS = 32

const matchAt = (pattern: RegExp, source: string, at: number): RegExpExecArray | null => {
  pattern.lastIndex = at
  return pattern.exec(source)
}

const isLineEnd = (char: string | undefined) => char === '\n' || char === '\r' || char === undefined

/** The end of the line a position is in, before its line break */
function lineEnd(source: string, at: number): number {
  let end = at
  while (!isLineEnd(source[end])) end++
  return end
}

const pastBreak = (source: string, end: number) =>
  source[end] === '\r' && source[end + 1] === '\n' ? end + 2 : Math.min(end + 1, source.length)

/**
 * Where a stretch ends that has the brackets inside of it in pairs: at the bracket that
 * closes the one around it, at the end of the line or at one of the `stops`.
 */
function balancedEnd(source: string, from: number, stops: string): number {
  let open = 0
  for (let at = from; at < source.length; at++) {
    const char = source[at]!
    if (char === '\\' && !isLineEnd(source[at + 1])) at++
    else if (isLineEnd(char) || stops.includes(char)) return at
    else if (char === '(' && ++open > MAX_BRACKETS) return at
    else if (char === ')' && open-- === 0) return at
  }
  return source.length
}

/** The destination in the brackets after a link's text */
function destinationAt(source: string, at: number): Stretch | null {
  const found = matchAt(DESTINATION, source, at)
  if (found) {
    const [all, inAngles] = found
    const start = at + all.length
    const end = inAngles === undefined ? balancedEnd(source, start, BLANK) : start
    if (matchAt(TITLE_AND_END, source, end)) {
      return inAngles === undefined
        ? { start, end }
        : { start: end - inAngles.length - 1, end: end - 1 }
    }
  }
  const start = at + 1
  const close = balancedEnd(source, start, '')
  if (source[close] !== ')') return null
  const title = TITLE_AT_END.exec(source.slice(Math.max(start, close - MAX_TITLE), close))
  const end = close - (title?.[0].length ?? 0)
  return LOOSE_PATH.test(source.slice(start, end)) ? { start, end } : null
}

/** The end of a tag, or -1 when what begins like one is none */
function tagEnd(source: string, from: number, limit: number): number {
  for (let at = from; at < limit; at++) {
    const char = source[at]
    if (char === '>') return at + 1
    if (char === '<') return -1
    if (char !== '"' && char !== "'") continue
    const close = source.indexOf(char, at + 1)
    if (close < 0 || close >= limit) return -1
    at = close
  }
  return -1
}

/** The end of a bare address, without the marks that end the sentence it stands in */
function bareEnd(source: string, start: number): number {
  let end = balancedEnd(source, start, `${BLANK}<>[]`)
  while ('?!.,:;*_~\'"'.includes(source[end - 1]!)) end--
  return end
}

/** Runs of backticks from a position on, by their length: where the next one of a length is */
class Backticks {
  private readonly runs = new Map<number, number[]>()

  constructor(source: string) {
    for (const { index, 0: run } of source.matchAll(/`+/g)) {
      const same = this.runs.get(run.length)
      if (same) same.push(index)
      else this.runs.set(run.length, [index])
    }
    for (const same of this.runs.values()) same.reverse()
  }

  /** Positions are asked for in order, so the ones passed are not looked at again */
  after(at: number, length: number): number {
    const same = this.runs.get(length)
    while (same && same.length > 0 && same.at(-1)! <= at) same.pop()
    return same?.at(-1) ?? Infinity
  }
}

export function markdownMarks(source: string): MarkdownMarks {
  const masked: Stretch[] = []
  const code: Stretch[] = []
  const backticks = new Backticks(source)
  let fence: { mark: string; isQuoted: boolean } | null = null
  let at = 0
  /** where the paragraph ends: code and tags do not go on over an empty line */
  let paragraphEnd = 0
  let brackets = 0

  const endOfParagraph = (from: number) => {
    let end = lineEnd(source, from)
    if (matchAt(ALONE, source, from)) return end
    for (;;) {
      const next = pastBreak(source, end)
      if (next >= source.length) return source.length
      if (matchAt(BEGINS, source, next) || matchAt(FENCE, source, next)) return end
      end = lineEnd(source, next)
    }
  }

  while (at < source.length) {
    const isLineStart = at === 0 || source[at - 1] === '\n' || source[at - 1] === '\r'
    if (isLineStart) {
      const end = lineEnd(source, at)
      const mark = matchAt(FENCE, source, at)?.[1]
      if (fence) {
        const isQuoted: boolean = matchAt(QUOTED, source, at) !== null
        if (!fence.isQuoted || isQuoted) {
          code.push({ start: at, end })
          const isClosing =
            mark?.startsWith(fence.mark) && /^[ \t>]*(?:`+|~+)[ \t]*$/.test(source.slice(at, end))
          if (isClosing) fence = null
          at = pastBreak(source, end)
          continue
        }
        fence = null
      }
      if (mark) {
        fence = { mark, isQuoted: matchAt(QUOTED, source, at) !== null }
        code.push({ start: at, end })
        at = pastBreak(source, end)
        continue
      }
      if (at >= paragraphEnd) {
        paragraphEnd = endOfParagraph(at)
        brackets = 0
      }
      const definition = matchAt(DEFINITION, source, at)
      if (definition) {
        const stop = at + definition[0].length
        for (const { index, 0: span } of definition[0].matchAll(CODE_IN_LABEL)) {
          code.push({ start: at + index, end: at + index + span.length })
        }
        masked.push({ start: stop - definition[1]!.length, end: stop })
        at = stop
        continue
      }
    }

    const char = source[at]
    if (char === '\\') {
      at += isLineEnd(source[at + 1]) ? 1 : 2
      continue
    }
    if (char === '`') {
      let length = 1
      while (source[at + length] === '`') length++
      const close = backticks.after(at, length)
      if (close < paragraphEnd) {
        code.push({ start: at, end: close + length })
        at = close + length
      } else at += length
      continue
    }
    if (char === '<') {
      if (source.startsWith('<!--', at)) {
        const close = source.indexOf('-->', at + 4)
        const end = close < 0 ? source.length : close + 3
        code.push({ start: at, end })
        at = end
        if (at > paragraphEnd) paragraphEnd = endOfParagraph(at)
        continue
      }
      const address = matchAt(ADDRESS, source, at)
      const tag = address ? null : matchAt(TAG_NAME, source, at)
      const end = address
        ? at + address[0].length
        : tag
          ? tagEnd(source, at + tag[0].length, paragraphEnd)
          : -1
      if (end > 0) {
        masked.push({ start: at, end })
        at = end
        const name = tag?.[1]!.toLowerCase()
        if ((name === 'script' || name === 'style') && !tag![0].startsWith('</')) {
          const close = source.slice(at).search(new RegExp(`</${name}`, 'i'))
          const stop = close < 0 ? source.length : at + close
          code.push({ start: at, end: stop })
          at = stop
          if (at > paragraphEnd) paragraphEnd = endOfParagraph(at)
        }
        continue
      }
    }
    if (char === '[') {
      const note = matchAt(NOTE, source, at)
      if (note) {
        // the name of another note is an address and a text at once
        code.push({ start: at + 2, end: at + 2 + note[1]!.length })
        at += 2 + note[1]!.length
        continue
      }
      brackets++
    }
    if (char === ']' && brackets > 0) {
      brackets--
      const destination = source[at + 1] === '(' ? destinationAt(source, at + 1) : null
      if (destination) {
        if (destination.start < destination.end) masked.push(destination)
        at = destination.end
        continue
      }
    }
    if (/\w/.test(char!) && !/[\w.+-]/.test(source[at - 1] ?? '')) {
      const bare = matchAt(BARE_ADDRESS, source, at)
      const email = bare ? null : matchAt(BARE_EMAIL, source, at)
      const end = bare
        ? Math.max(at + bare[0].length, bareEnd(source, at))
        : at + (email?.[0].length ?? 0)
      if (end > at) {
        masked.push({ start: at, end })
        at = end
        continue
      }
    }
    at++
  }
  return { masked, code }
}
