/** Below this much free memory the PC counts as short, whatever its size */
export const LOW_MEMORY_FLOOR_MB = 512
/** …and below this share of its physical memory */
export const LOW_MEMORY_SHARE = 0.08

export function lowMemoryLineMB(totalMB: number): number {
  return Math.max(LOW_MEMORY_FLOOR_MB, totalMB * LOW_MEMORY_SHARE)
}

export function isLowMemory(freeMB: number, totalMB: number): boolean {
  return freeMB < lowMemoryLineMB(totalMB)
}
