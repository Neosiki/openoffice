/** Shared texts: the same characters with any blanks between the words, and the particle after */
import { adjustFollowingParticle } from '@genoffice/agent-core/pseudonym-vault'
import type { Span } from './scan'

/** Letters that join what stands beside them into one word. Some scripts write without blanks */
const JOINING =
  /(?![\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}])[\p{L}\p{M}\p{N}]/u
/** Scripts in which the same words are written with a blank between them or without */
const LOOSE = /[\p{sc=Hang}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}]/u

const PARTICLES =
  /^(?:(?:으로|로)(?:부터|서|써)?|에게서|에게|에서부터|에서|에|한테서|한테|께서|께|이?라(?:는|고|도|면)|이?란|이?나|이?랑|이며|이든지?|이고|이지만|이다|입니다|이었다|이었고|인데|인|이자|처럼|같이|보다|부터|까지|마저|조차|밖에|뿐|하고|은|는|이|가|을|를|과|와|의|도|만){1,3}$/

/** What may close a word in before its particle: “시민회관”은, **시민회관**은 */
const CLOSING = /^["'”’」』〉》>*_]{0,3}/

/** The particle a word is followed by, when nothing but particles is written after it */
function particleAt(text: string, word: string, at: number): string | undefined {
  const run = /^[가-힣]{1,12}(?![가-힣])/.exec(text.slice(at, at + 13))?.[0]
  if (!run || !PARTICLES.test(run)) return undefined
  // "시민회관로" is a street: the particle after that sound would be 으로
  const hangul = /[가-힣]$/.test(word)
  return hangul && fitted(word, run) !== run ? undefined : run
}

/**
 * The particle the way it is said after `word`. The rule itself knows a particle that
 * stands alone; "으로는" and "과의" are one with another behind it.
 */
function fitted(word: string, particle: string): string {
  const [, head, rest] = /^(으로|로|과|와)(는|도|만|의|부터|까지)$/.exec(particle) ?? []
  return head && rest
    ? adjustFollowingParticle(word, head) + rest
    : adjustFollowingParticle(word, particle)
}

export interface TextFind extends Span {
  /** The value runs on into another word: "시민회관" in "시민회관역" */
  partOfWord: boolean
}

function patternOf(value: string): RegExp {
  const words = value.split(/\s+/)
  let source = ''
  words.forEach((word, i) => {
    if (i) {
      const [last, first] = [words[i - 1]!.at(-1)!, word[0]!]
      source += LOOSE.test(last) || LOOSE.test(first) ? '\\s*' : '\\s+'
    }
    source += word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
  })
  return new RegExp(source, 'gu')
}

/** Every place that has these characters, whatever the number and the kind of blanks */
export function readTexts(text: string, value: string): TextFind[] {
  const wanted = value.trim()
  // most paragraphs do not even have the first word
  if (!wanted || !text.includes(wanted.split(/\s/, 1)[0]!)) return []
  const finds: TextFind[] = []
  for (const match of text.matchAll(patternOf(wanted))) {
    const { index: start } = match
    const end = start + match[0].length
    const joins = (one: string | undefined, other: string | undefined) =>
      one !== undefined && other !== undefined && JOINING.test(one) && JOINING.test(other)
    const partOfWord =
      joins(text[start - 1], text[start]) ||
      (joins(text[end - 1], text[end]) && particleAt(text, match[0], end) === undefined)
    finds.push({ start, end, partOfWord })
  }
  return finds
}

/** The new text over the lines of the place: a title in two lines stays in two */
export function inLinesOf(was: string, now: string): string {
  const gaps = was.match(/\s+/g) ?? []
  let i = 0
  return now.replace(/\s+/g, (blank) => {
    const gap = gaps[i++]
    return gap && /[\n\v\f\r\u2028\u2029]/.test(gap) ? gap : blank
  })
}

/**
 * The particle after `end`, with what closes the word in before it, as it was after the old word and as it has to be after the
 * new one, or null when it stays.
 */
export function particleAfter(
  text: string,
  end: number,
  was: string,
  now: string,
): { was: string; now: string } | null {
  const closing = CLOSING.exec(text.slice(end, end + 3))![0]
  const particle = particleAt(text, was, end + closing.length)
  const next = particle && fitted(now, particle)
  return particle && next && next !== particle
    ? { was: closing + particle, now: closing + next }
    : null
}
