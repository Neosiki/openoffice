/**
 * What the video tab may reach: the editor's own local server, nothing else.
 * Pure rules; `video-session.ts` puts them on the tab's session.
 */

const LOOPBACK = /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/

/** Parts of the server that reach outside, update it, or collect other programs' logs. */
const REFUSED_PATHS = ['/api/update', '/api/diagnostics', '/api/community', '/api/account']

/**
 * Whether the tab may load `url`. `ports` are the loopback ports the server
 * said it listens on; another program's local server is not reachable.
 */
export function isAllowedVideoRequest(url: string, ports: ReadonlySet<string>): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return true
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'ws:') return false
  if (!LOOPBACK.test(parsed.hostname) || !ports.has(parsed.port)) return false
  return !REFUSED_PATHS.some(
    (path) => parsed.pathname === path || parsed.pathname.startsWith(`${path}/`),
  )
}

/** The project shown at an editor address (`/projects/<id>`), or null. */
export function projectIdOf(url: string): string | null {
  try {
    const match = /^\/projects\/([^/]+)/.exec(new URL(url).pathname)
    return match ? decodeURIComponent(match[1]!) : null
  } catch {
    return null
  }
}
