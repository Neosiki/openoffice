/** The groups in `transcript.alike`, read and changed without trusting what is there. */

import type { Transcript } from './types'

/**
 * Groups of two or more different members out of whatever `value` is. `read`
 * gives a member, or null for one that cannot be in a group.
 */
export function readGroups<T>(value: unknown, read: (member: unknown) => T | null): T[][] {
  const groups: T[][] = []
  for (const raw of Array.isArray(value) ? (value as unknown[]) : []) {
    const members = new Set<T>()
    for (const one of Array.isArray(raw) ? (raw as unknown[]) : []) {
      const member = read(one)
      if (member !== null) members.add(member)
    }
    if (members.size > 1) groups.push([...members])
  }
  return groups
}

type Groups = readonly (readonly string[])[]

/** The same object when nothing changes, and no key when no group is left. */
export function withGroups(transcript: Transcript, groups: Groups): Transcript {
  const { alike, ...rest } = transcript
  if (JSON.stringify(alike ?? []) === JSON.stringify(groups)) return transcript
  return groups.length > 0 ? { ...rest, alike: groups } : rest
}

/** Follows a change of the speakers: `now` tells who somebody is now, null for nobody. */
export const regroup = (transcript: Transcript, now: (id: string) => string | null): Transcript =>
  transcript.alike
    ? withGroups(
        transcript,
        readGroups<string>(transcript.alike, (id) => now(id as string)),
      )
    : transcript

/** Whether a person has given two of them different names, and so told them apart. */
export function namedApart({ speakers }: Transcript, group: readonly string[]): boolean {
  const names = speakers.flatMap(({ id, name }) =>
    name !== null && group.includes(id) ? name : [],
  )
  return new Set(names).size > 1
}
