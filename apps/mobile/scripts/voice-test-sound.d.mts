export interface SoundJump {
  atMs: number
  missingMs: number
}
export interface SessionGap {
  atMs: number
  lengthMs: number
  reason: string
}
export function findJumps(samples: Int16Array): SoundJump[]
export function compare(
  session: { gaps: SessionGap[] },
  jumps: SoundJump[],
): {
  gaps: (SessionGap & { foundMs: number | null; modulo: number })[]
  unexplained: SoundJump[]
}
