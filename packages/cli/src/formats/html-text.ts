import { decodeHtmlBytes as decodeHtml } from '@genoffice/file-parse/html-charset'
import { sniffUtf16WithoutBom } from '../fs'
import { CliError, EXIT } from '../result'

/**
 * An HTML file's bytes as text: UTF-16 without a byte order mark by its NUL pattern, as `decodeText`
 * reads it, and everything else as attachments are read (`@genoffice/file-parse/html-charset`).
 */
export function decodeHtmlBytes(bytes: Uint8Array): string {
  const utf16 = sniffUtf16WithoutBom(bytes)
  const text = utf16 ? new TextDecoder(utf16).decode(bytes) : decodeHtml(bytes)
  if (text === null) {
    throw new CliError(
      EXIT.usage,
      'Unsupported text encoding: BOM-declared UTF-32 cannot be decoded (UTF-8 and UTF-16 are supported)',
      undefined,
      { reason: 'unsupported' },
    )
  }
  return text
}
