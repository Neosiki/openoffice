import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { parseFileToText, redactHtmlSource } from '@genoffice/file-parse'

/** larger non-ZIP files are indexed by name and folder only */
export const MAX_EXTRACT_BYTES = 64 * 1024 * 1024
/** ZIP document formats streamed by ieum-parse-sidecar without the 64 MiB indexing cap */
export const ZIP_INDEX_UNLIMITED_EXTS: ReadonlySet<string> = new Set([
  'docx',
  'xlsx',
  'xlsm',
  'pptx',
  'odt',
  'epub',
  'xmind',
])
/** body text kept for snippets and indexed; longer files are cut */
export const MAX_BODY_CHARS = 1_000_000

export type Extracted =
  { kind: 'text'; text: string } | { kind: 'name-only' } | { kind: 'error'; error: string }

const MARKUP_EXTS = new Set(['html', 'htm'])

function stripMarkup(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * A page's text, decoded by its byte order mark as a read of it as material
 * decodes it, so that the marks of a UTF-16 page are seen. Null for UTF-32,
 * which that read refuses too.
 */
function pageText(bytes: Uint8Array): string | null {
  const [a, b, c, d] = bytes
  if (
    (a === 0xff && b === 0xfe && c === 0 && d === 0) ||
    (a === 0 && b === 0 && c === 0xfe && d === 0xff)
  )
    return null
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  return new TextDecoder('utf-8').decode(bytes)
}

export async function extractText(path: string): Promise<Extracted> {
  try {
    const st = await stat(path)
    const ext = extname(path).slice(1).toLowerCase()
    if (!ZIP_INDEX_UNLIMITED_EXTS.has(ext) && st.size > MAX_EXTRACT_BYTES) {
      return { kind: 'name-only' }
    }
    if (MARKUP_EXTS.has(ext)) {
      // what the page withholds from a model goes before the tags do: the index
      // feeds excerpts to the knowledge base and the reranker. A mark that cannot
      // be processed throws, and the catch below keeps the body out of the index
      const page = pageText(await readFile(path))
      if (page === null) return { kind: 'error', error: 'unsupported text encoding (UTF-32)' }
      return {
        kind: 'text',
        text: stripMarkup(redactHtmlSource(page)).slice(0, MAX_BODY_CHARS),
      }
    }
    const parsed = await parseFileToText(path)
    if (parsed.kind === 'unsupported') return { kind: 'name-only' }
    if (!parsed.ok || parsed.kind !== 'text')
      return { kind: 'error', error: parsed.error ?? 'parse failed' }
    return { kind: 'text', text: (parsed.text ?? '').slice(0, MAX_BODY_CHARS) }
  } catch (e) {
    return { kind: 'error', error: e instanceof Error ? e.message : String(e) }
  }
}
