import { WORK_LIMITS } from '@genoffice/project-store/work-api'

/** The sentences of a project's instructions the app adds: what fits, and where it goes */

/** Line breaks, control characters, and what makes a line read otherwise than it is written */
const NOT_ONE_LINE = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u
const LIST_MARK = /^\s*[-*+](?:\s+|$)/

/** The sentence as it is written into the instructions; null when it is no such sentence */
export function cleanRule(text: string): string | null {
  const line = text.trim()
  if (NOT_ONE_LINE.test(line)) return null
  const rule = line.replace(LIST_MARK, '').replace(/\s+/g, ' ').trim()
  return rule !== '' && Array.from(rule).length <= WORK_LIMITS.ruleChars ? rule : null
}

const keyOf = (line: string) =>
  line.replace(LIST_MARK, '').replace(/\s+/g, ' ').trim().normalize('NFC')

/**
 * `text` with a line for each sentence it does not have yet at its end, in its own line
 * endings; null when it has them all. What is there stays as it is.
 */
export function withRules(text: string, rules: readonly string[]): string | null {
  const known = new Set(
    text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map(keyOf),
  )
  const added = rules.filter((rule) => {
    const key = keyOf(rule)
    if (known.has(key)) return false
    known.add(key)
    return true
  })
  if (added.length === 0) return null
  const last = text.lastIndexOf('\n')
  const eol = last > 0 && text[last - 1] === '\r' ? '\r\n' : '\n'
  const isOpen = text !== '' && text !== '\uFEFF' && !text.endsWith('\n')
  return `${text}${isOpen ? eol : ''}${added.map((rule) => `- ${rule}${eol}`).join('')}`
}
