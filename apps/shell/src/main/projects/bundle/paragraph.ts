/** A paragraph as the screens show it around a place, and as `bundle.json` remembers it */
import { createHash } from 'node:crypto'
import { CONTEXT_CHARS } from './types'

const BREAKS = /[\t\n\v\f\r\u0085\u2028\u2029]/g

/** Tabs and line breaks as blanks; positions stay what they are */
export const inOneLine = (text: string): string => text.replace(BREAKS, ' ')

/** The name of a paragraph: the first 16 hex digits of the SHA-256 of its text */
export const paragraphHash = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 16)

const isPair = (text: string, at: number): boolean =>
  /^[\ud800-\udbff][\udc00-\udfff]$/.test(text.slice(at - 1, at + 1))

/** What stands on both sides of a place, cut to `CONTEXT_CHARS` and never within a character */
export function around(
  text: string,
  start: number,
  end: number,
): { before: string; after: string } {
  let from = Math.max(0, start - CONTEXT_CHARS)
  let to = Math.min(text.length, end + CONTEXT_CHARS)
  if (from > 0 && isPair(text, from)) from++
  if (to < text.length && isPair(text, to)) to--
  return { before: inOneLine(text.slice(from, start)), after: inOneLine(text.slice(end, to)) }
}
