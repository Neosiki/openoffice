/** What people call a value where they write it: "Fee: 50,000", a table row, "the fee is 50,000" */
import { SHARED_LIMITS } from '@genoffice/project-store/bundle-api'
import { writtenValues } from './values'

interface Span {
  start: number
  end: number
}

/** How far before a value its name may stand */
const REACH = 80
/** Marks a text file puts around a word */
const MARKS = '[\\s*_`"\'“”‘’)\\]]*'
const HEADING = new RegExp(
  `(?<![\\p{L}\\p{N}])(\\p{L}[\\p{L}\\p{N} ·&/-]{0,19}?)${MARKS}[:：](?!//)`,
  'gu',
)
/** A sentence of its own, or a word that another value than the heading's may belong to */
const OTHER_WORDS = /[\p{L})][.!?。]\s|\p{L}{3,}/u
const LAST_WORD = /(?<![\p{L}\p{N}])(\p{L}[\p{L}\p{N}]*)[\s(（*_"'“‘[~∼〜–-]*$/u
/** What Korean puts behind a word to say what it does in the sentence, the longest first */
const PARTICLE = /(?:에서|부터|까지|으로|은|는|이|가|을|를|의|에|로|와|과|도|만)$/
const PARTICLE_ALONE = /^(?:에서|부터|까지|으로|또는|그리고|오전|오후)$/
/** Shorter words of other languages before a value are "on", "from", "le", "am" */
const LATIN_WORD =
  /^(?!(?:from|until|till|before|after|about|between|dated|over|with)$)\p{L}{4,}$/iu

const tidy = (name: string) =>
  name.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, SHARED_LIMITS.nameChars).trim()

/** The heading in `lead` that still speaks of what comes right after it */
function headingOf(lead: string): string {
  const heading = [...lead.matchAll(HEADING)].at(-1)
  if (!heading) return ''
  return OTHER_WORDS.test(lead.slice(heading.index + heading[0].length)) ? '' : heading[1]!
}

function wordBefore(lead: string): string {
  const word = LAST_WORD.exec(lead)?.[1] ?? ''
  if (!/[가-힣]$/.test(word)) return LATIN_WORD.test(word) ? word : ''
  if (PARTICLE_ALONE.test(word)) return ''
  const bare = word.replace(PARTICLE, '')
  // the last letter of a short word is more likely its own
  return bare.length > 1 ? bare : word
}

/** The first cell of a row, unless it is a value or a number itself */
export function rowName(label: string | undefined): string {
  const name = tidy(label ?? '')
  return /\p{L}/u.test(name) && writtenValues(name).length === 0 ? name : ''
}

/**
 * The name of the value at `hits[index]`, '' when nothing names it or only one letter does.
 * `row`: of the table row it stands in.
 */
export function nameOf(text: string, hits: readonly Span[], index: number, row: string): string {
  const { start } = hits[index]!
  const from = Math.max(0, start - REACH)
  // other values in between say nothing about the name
  let lead = ''
  let end = start
  for (let n = index - 1; n >= 0 && hits[n]!.end > from; n--) {
    lead = ` ${text.slice(hits[n]!.end, end)}${lead}`
    end = hits[n]!.start
  }
  lead = text.slice(from, Math.max(from, end)) + lead
  const names = [headingOf(lead), row, wordBefore(lead)].map(tidy)
  return names.find((name) => name.length > 1) ?? ''
}
