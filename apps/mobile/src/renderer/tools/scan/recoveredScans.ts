/**
 * Scans that came back after the app was closed, until the person has seen them. The native
 * side hands each over once, so they wait here while no scan home is open to say so.
 */
import type { ScanRecoveredPages } from '@genoffice/mobile-bridge/scan'

let waiting: readonly ScanRecoveredPages[] = []

/** Adds what is new and returns the one to tell first. */
export async function collectRecoveredScans(
  take: () => Promise<readonly ScanRecoveredPages[]>,
): Promise<ScanRecoveredPages | null> {
  const fresh: unknown = await take().catch(() => [])
  if (Array.isArray(fresh)) waiting = [...waiting, ...(fresh as ScanRecoveredPages[])]
  return waiting[0] ?? null
}

/** Seen or opened: it is not told again. Returns the next one. */
export function dismissRecoveredScan(seen: ScanRecoveredPages): ScanRecoveredPages | null {
  waiting = waiting.filter((item) => item !== seen)
  return waiting[0] ?? null
}

export function resetRecoveredScansForTest(): void {
  waiting = []
}
