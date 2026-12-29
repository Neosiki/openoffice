/// Single validation gate for every `shell.openExternal` call in the suite.
/// URLs reaching the main process (renderer IPC, window-open handlers, links
/// embedded in documents) are untrusted; anything that is not a well-formed
/// URL on the protocol allowlist is rejected so file:, javascript:, custom
/// app schemes, etc. can never reach the OS handler.

export interface SafeExternalUrlOptions {
  /** Protocol allowlist (with trailing colon). Defaults to http/https only. */
  allowedProtocols?: readonly string[]
}

const DEFAULT_PROTOCOLS: readonly string[] = ['http:', 'https:']

/**
 * Returns the trimmed URL string when it parses and its protocol is on the
 * allowlist, otherwise null. Callers must not fall back to opening the raw
 * input. Trims because the WHATWG parser silently strips surrounding
 * whitespace, so validating the raw input but returning it verbatim would
 * hand `shell.openExternal` a URL that fails there.
 *
 * Embedded C0 controls and DEL are rejected: the parser drops tab, LF and CR
 * while parsing, so a string that still contains them is not the URL that
 * was validated.
 */
export function safeExternalUrl(url: unknown, options?: SafeExternalUrlOptions): string | null {
  if (typeof url !== 'string') return null
  const text = url.trim()
  // eslint-disable-next-line no-control-regex -- C0/DEL are the bytes the parser strips or rewrites
  if (/[\u0000-\u001F\u007F]/.test(text)) return null
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return null
  }
  const allowed = options?.allowedProtocols ?? DEFAULT_PROTOCOLS
  return allowed.includes(parsed.protocol) ? text : null
}
