/**
 * What in a document points outside of it: links, linked pictures and the fields that fetch
 * something. Changing texts and lines brings none along, and the new bytes are checked for it.
 */
import { CTRL_HEADER, openBinary, StreamReader } from '../files/hangul5-file'
import { markdownMarks } from '../files/markdown-marks'
import { Parts } from '../files/parts'
import { decodeText } from '../files/text-file'
import { isOleFile } from '../files/zip'
import { isMarkdown } from './view'

const RELATIONS = /\.rels$/i
const RELATION = /<(?:\w+:)?Relationship\s[^>]*>/g
const IS_EXTERNAL = /\bTargetMode\s*=\s*["']External["']/i
const TARGET = /\bTarget\s*=\s*(?:"([^"]*)"|'([^']*)')/

const WORD_STORY = /^word\/.*\.xml$/i
const FIELD_CODE = /<w:instrText[^>]*>([^<]*)|\bw:instr\s*=\s*"([^"]*)"/g
/** The words that begin a field which goes to an address, or an address itself */
const REACHES_OUT = /HYPERLINK|INCLUDE|LINK|DDE|IMPORT|DATABASE|:\/\//i

const HANGUL_PART = /^Contents\/.*\.(?:xml|hpf)$/i
const HANGUL_LINK =
  /<(?:\w+:)?fieldBegin\s[^>]*\btype\s*=\s*"HYPERLINK"[^>]*>|<(?:\w+:)?item\s[^>]*\bisEmbeded\s*=\s*"0"[^>]*>/g
/** Numbers of fields are given anew */
const OWN_NUMBERS = /\s(?:id|fieldid|instid)\s*=\s*"[^"]*"/gi

/** `%hlk`, as the four letters lie in the file */
const HANGUL5_LINK = Buffer.from('klh%', 'latin1')

const ADDRESS =
  /^(?:[a-z][a-z\d+.-]*:|www\.|\/\/|\\\\)|:\/\/|\bmailto:|["'=]\s*\/\/|[^\s<>@]@[^\s<>@]/i

function inZip(bytes: Uint8Array): string[] {
  const parts = new Parts(bytes)
  const out: string[] = []
  for (const name of parts.names) {
    if (RELATIONS.test(name)) {
      for (const [relation] of parts.xml(name).matchAll(RELATION)) {
        const target = TARGET.exec(relation)
        if (IS_EXTERNAL.test(relation)) out.push(target?.[1] ?? target?.[2] ?? '')
      }
    } else if (WORD_STORY.test(name)) {
      for (const [, code = '', simple = ''] of parts.xml(name).matchAll(FIELD_CODE)) {
        if (REACHES_OUT.test(code + simple)) out.push(code + simple)
      }
    } else if (HANGUL_PART.test(name)) {
      for (const [link] of parts.xml(name).matchAll(HANGUL_LINK)) {
        out.push(link.replace(OWN_NUMBERS, ''))
      }
    }
  }
  return out
}

function inHangul5(bytes: Uint8Array): string[] {
  const { opened, sections } = openBinary(bytes)
  const reader = new StreamReader(opened)
  return Array.from({ length: sections }, (_, n) => reader.section(n)).flatMap(
    ({ data, records }) =>
      records
        .filter(
          ({ tag, body }) =>
            tag === CTRL_HEADER && HANGUL5_LINK.equals(data.subarray(body, body + 4)),
        )
        // the last four bytes number the field
        .map(({ body, end }) => data.toString('latin1', body, Math.max(body, end - 4))),
  )
}

function inMarkdown(bytes: Uint8Array): string[] {
  const { text } = decodeText(bytes)
  return markdownMarks(text)
    .masked.map(({ start, end }) => text.slice(start, end))
    .filter((address) => ADDRESS.test(address))
}

function outsideOf(ext: string, bytes: Uint8Array): string[] {
  if (isMarkdown(ext)) return inMarkdown(bytes)
  return isOleFile(bytes) ? inHangul5(bytes) : inZip(bytes)
}

/** Whether the new bytes point somewhere the old ones do not, or more often */
export function pointsFurther(ext: string, before: Uint8Array, after: Uint8Array): boolean {
  const left = new Map<string, number>()
  for (const address of outsideOf(ext, before)) left.set(address, (left.get(address) ?? 0) + 1)
  return outsideOf(ext, after).some((address) => {
    const count = left.get(address) ?? 0
    left.set(address, count - 1)
    return count === 0
  })
}
