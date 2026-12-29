import { looksKorean } from '@genoffice/xlsx-gateway/gateway/csv-import'
import { RedactionMarkError } from './redaction-error'

/**
 * An HTML file's bytes as text, for every reader of HTML outside the HTML editor:
 * attachments and the index (parse.ts) and the terminal command (packages/cli).
 * On its own entry point, so the terminal command does not take the other
 * formats' readers into its bundle.
 */

/** The declaration is ASCII and stands in the first kilobytes. */
const HEAD_BYTES = 4096

/**
 * Labels a page's own declaration cannot mean, by the WHATWG name of what they
 * stand for. Such a declaration counts as absent.
 */
const IGNORED_LABELS = new Set([
  // UTF-16: the declaration itself could not have been read as ASCII
  'csunicode',
  'iso-10646-ucs-2',
  'ucs-2',
  'unicode',
  'unicodefeff',
  'utf-16',
  'utf-16le',
  'unicodefffe',
  'utf-16be',
  // "replacement", which only ever decodes to one U+FFFD
  'csiso2022kr',
  'hz-gb-2312',
  'iso-2022-cn',
  'iso-2022-cn-ext',
  'iso-2022-kr',
  'replacement',
  // puts every byte above 0x7F into the Private Use Area
  'x-user-defined',
  // reads ASCII as Japanese after an escape, which can hide a redaction mark
  'iso-2022-jp',
  'csiso2022jp',
])

/** Without its comments, one cut off by the end of the head included. `<!-->` is a whole comment. */
function withoutComments(head: string): string {
  let out = ''
  let at = 0
  while (at < head.length) {
    const start = head.indexOf('<!--', at)
    if (start < 0) return out + head.slice(at)
    out += `${head.slice(at, start)} `
    if (head.startsWith('<!-->', start)) {
      at = start + 5
      continue
    }
    const end = head.indexOf('-->', start + 4)
    if (end < 0) return out
    at = end + 3
  }
  return out
}

function attributesOf(tag: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const match of tag.matchAll(/([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const name = match[1]!.toLowerCase()
    if (!out.has(name)) out.set(name, match[2] ?? match[3] ?? match[4] ?? '')
  }
  return out
}

/**
 * The charset the page declares: the first `<meta>` in document order that
 * declares one, as `charset` or as an http-equiv Content-Type, else the XML
 * declaration's encoding. The word `charset=` in another attribute, or in a
 * comment, declares nothing.
 */
function declaredCharset(bytes: Uint8Array): string | undefined {
  const head = withoutComments(new TextDecoder('latin1').decode(bytes.subarray(0, HEAD_BYTES)))
  // a `>` inside a quoted value does not end the tag
  for (const [, tag] of head.matchAll(/<meta\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi)) {
    const attributes = attributesOf(tag!)
    const direct = attributes.get('charset')?.trim()
    if (direct) return direct
    if (!/^\s*content-type\s*$/i.test(attributes.get('http-equiv') ?? '')) continue
    const content = attributes.get('content') ?? ''
    const match = /charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"';]+))/i.exec(content)
    const value = match?.[1] ?? match?.[2] ?? match?.[3]
    if (value) return value
  }
  return /^\s*<\?xml\b[^>]*\bencoding\s*=\s*["']?\s*([a-z0-9_:.-]+)/i.exec(head)?.[1]
}

function decoderFor(label: string | undefined): InstanceType<typeof TextDecoder> | null {
  if (!label || IGNORED_LABELS.has(label.toLowerCase())) return null
  try {
    return new TextDecoder(label)
  } catch {
    return null // a name no decoder has
  }
}

const REDACTION_MARK = /gx-redact|gx:redact/i

function startsWith(bytes: Uint8Array, ...head: number[]): boolean {
  return head.every((byte, index) => bytes[index] === byte)
}

function koreanText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('euc-kr', { fatal: true }).decode(bytes)
    return looksKorean(text) ? text : null
  } catch {
    return null
  }
}

function textOf(bytes: Uint8Array): string | null {
  if (startsWith(bytes, 0x00, 0x00, 0xfe, 0xff) || startsWith(bytes, 0xff, 0xfe, 0x00, 0x00)) {
    return null
  }
  if (startsWith(bytes, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes)
  if (startsWith(bytes, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const declared = decoderFor(declaredCharset(bytes))
    if (declared) return declared.decode(bytes)
    return koreanText(bytes) ?? new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * HTML bytes as text: a byte order mark first, then valid UTF-8, then the charset
 * the page declares, then Korean when the text clearly is, then windows-1252. Valid UTF-8 comes before the declaration
 * because the HTML editor always saves UTF-8, also a page whose declaration from
 * before still names another charset; reading that by its declaration would break
 * the text and could hide a redaction mark. null only for UTF-32, which is not
 * read. Throws when a redaction mark in the bytes is not in the text.
 */
export function decodeHtmlBytes(bytes: Uint8Array): string | null {
  const text = textOf(bytes)
  if (text === null) return null
  if (!REDACTION_MARK.test(text) && REDACTION_MARK.test(new TextDecoder('latin1').decode(bytes))) {
    throw new RedactionMarkError('a mark in the file is lost in the encoding it is read with')
  }
  return text
}
