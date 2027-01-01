import { win32 } from 'node:path'

/**
 * Whether a path a document names is on another computer. On Windows, asking only whether
 * `\\host\share\x.png` exists connects to that host and signs in to it with the person's account,
 * so a received document could make this PC call out as soon as it is opened. Ask this before the
 * first look at such a path. The shares `beside` lies on (the open document, the default save
 * folder) are known already and stay readable.
 */
export function isOnAnotherHost(
  path: string,
  beside: readonly string[],
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform !== 'win32') return false
  const root = rootOf(path)
  return root.startsWith('\\\\') && !beside.some((known) => rootOf(known) === root)
}

const rootOf = (path: string): string => win32.parse(win32.normalize(path)).root.toLowerCase()
