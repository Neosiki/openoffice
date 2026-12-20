/** How much each person said, and where each one is heard best. */
import type { Lane, Speaker, Transcript } from '@genoffice/voice-note'

export interface SpokenTime {
  ms: number
  /** 0 to 1, of all that was said */
  share: number
}

export function spokenTimes({
  speakers,
  turns,
  lanes,
}: Pick<Transcript, 'speakers' | 'turns' | 'lanes'>): Map<string, SpokenTime> {
  const spoken = new Map(speakers.map(({ id }) => [id, 0]))
  // Without lanes, as in a note from elsewhere, the text tells.
  for (const { speaker, startMs, endMs } of lanes.length > 0 ? lanes : turns) {
    spoken.set(speaker, (spoken.get(speaker) ?? 0) + Math.max(0, endMs - startMs))
  }
  const all = [...spoken.values()].reduce((sum, ms) => sum + ms, 0)
  return new Map([...spoken].map(([id, ms]) => [id, { ms, share: all > 0 ? ms / all : 0 }]))
}

const SAMPLE_MS = 5_000

/**
 * About five seconds in which only this person speaks: out of the longest such
 * stretch, as that is a voice and not a word thrown in. Null: they say nothing.
 */
export function voiceSample(
  { lanes, turns }: Pick<Transcript, 'lanes' | 'turns'>,
  speaker: string,
): { startMs: number; endMs: number } | null {
  const said: readonly Pick<Lane, 'speaker' | 'startMs' | 'endMs'>[] =
    lanes.length > 0 ? lanes : turns
  const others = said
    .filter((one) => one.speaker !== speaker)
    .sort((a, b) => a.startMs - b.startMs)
  let best: { startMs: number; endMs: number } | null = null
  const consider = (startMs: number, endMs: number) => {
    if (endMs > startMs && (!best || endMs - startMs > best.endMs - best.startMs)) {
      best = { startMs, endMs }
    }
  }
  for (const own of said) {
    if (own.speaker !== speaker) continue
    let from = own.startMs
    for (const other of others) {
      if (other.startMs >= own.endMs) break
      if (other.endMs <= from) continue
      consider(from, Math.min(other.startMs, own.endMs))
      from = Math.max(from, other.endMs)
    }
    consider(from, own.endMs)
  }
  // Somebody who is never heard alone is heard together with others.
  const found: { startMs: number; endMs: number } | undefined =
    best ?? said.find((one) => one.speaker === speaker)
  if (!found) return null
  return { startMs: found.startMs, endMs: Math.min(found.endMs, found.startMs + SAMPLE_MS) }
}

/**
 * Who stays when several people become one: somebody with a name before somebody
 * without, and among those the one who spoke most.
 */
export function whoStays(
  ids: readonly string[],
  speakers: readonly Speaker[],
  times: ReadonlyMap<string, SpokenTime>,
): string | undefined {
  const picked = speakers.filter(({ id }) => ids.includes(id))
  const named = picked.filter(({ name }) => name !== null)
  const spoken = (id: string) => times.get(id)?.ms ?? 0
  return (named.length > 0 ? named : picked).sort((a, b) => spoken(b.id) - spoken(a.id))[0]?.id
}
