/** The times of the Trim dialog: how they are written and typed, and how far each may go. */

/** Between the two ends of a clip at the least, in ms */
export const LEAST_CLIP_MS = 100

/** 75.3 s as PowerPoint writes it: 01:15.300 */
export function formatClipTime(ms: number): string {
  const whole = Math.max(0, Math.round(ms))
  const pad = (n: number, width = 2) => String(n).padStart(width, '0')
  return `${pad(Math.floor(whole / 60000))}:${pad(Math.floor(whole / 1000) % 60)}.${pad(whole % 1000, 3)}`
}

/** "1:15.3", "75.3" or "75,3" as ms; null when it is no time. */
export function parseClipTime(text: string): number | null {
  const m = /^\s*(?:(\d+):)?(?:(\d+):)?(\d+(?:[.,]\d*)?|[.,]\d+)\s*$/.exec(text)
  if (!m) return null
  const [, a, b, s] = m
  const minutes = b === undefined ? Number(a ?? 0) : Number(a) * 60 + Number(b)
  return Math.round((minutes * 60 + Number(s!.replace(',', '.'))) * 1000)
}

export interface Clip {
  start: number
  end: number
}

/** The clip with one end moved to `ms`, inside the media and short of the other end. */
export function moveClipEnd(clip: Clip, which: keyof Clip, ms: number, length: number): Clip {
  const span = Math.max(0, clip.end - clip.start)
  const least = Math.min(LEAST_CLIP_MS, length, span || Math.min(LEAST_CLIP_MS, length))
  return which === 'start'
    ? {
        ...clip,
        start: Math.round(Math.min(Math.max(0, ms), Math.max(0, clip.end - least))),
      }
    : {
        ...clip,
        end: Math.round(Math.max(Math.min(length, ms), Math.min(length, clip.start + least))),
      }
}
