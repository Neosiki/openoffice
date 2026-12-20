import { newId } from '../model/ids'
import type { Lane, Transcript, Turn, VoiceNote } from '../model/types'

export const withTranscript = (note: VoiceNote, change: Partial<Transcript>): VoiceNote => ({
  ...note,
  transcript: { ...note.transcript, ...change },
})

/**
 * The number to show for a speaker without a name: the order in which people
 * first speak. Named speakers are counted too, so naming one does not renumber
 * the others.
 */
export function speakerNumbers({ speakers, turns, lanes }: Transcript): Map<string, number> {
  const known = new Set(speakers.map((speaker) => speaker.id))
  const numbers = new Map<string, number>()
  const heard = [...lanes].sort((a, b) => a.startMs - b.startMs)
  const inOrder = [turns, heard].flatMap((list) => list.map((item) => item.speaker))
  for (const id of [...inOrder, ...known]) {
    if (known.has(id) && !numbers.has(id)) numbers.set(id, numbers.size + 1)
  }
  return numbers
}

/** An empty name goes back to the shown number. */
export function renameSpeaker(note: VoiceNote, id: string, name: string): VoiceNote {
  const next = name.trim() || null
  const { speakers } = note.transcript
  if (!speakers.some((speaker) => speaker.id === id && speaker.name !== next)) return note
  return withTranscript(note, {
    speakers: speakers.map((speaker) => (speaker.id === id ? { ...speaker, name: next } : speaker)),
  })
}

/** Gives one turn to another speaker, with its part of the playback lanes. */
export function setTurnSpeaker(note: VoiceNote, turnId: string, speaker: string): VoiceNote {
  const { speakers, turns, lanes } = note.transcript
  const at = turns.findIndex((turn) => turn.id === turnId)
  const turn = turns[at]
  if (!turn || turn.speaker === speaker || !speakers.some(({ id }) => id === speaker)) return note
  const next = turns.slice()
  next[at] = { ...turn, speaker, edited: true }
  return withTranscript(note, { turns: next, lanes: moveLanes(lanes, turn, speaker) })
}

/** "A new speaker" on one turn. */
export function setTurnToNewSpeaker(note: VoiceNote, turnId: string, id = newId()): VoiceNote {
  if (!note.transcript.turns.some((turn) => turn.id === turnId)) return note
  return setTurnSpeaker(addSpeaker(note, id), turnId, id)
}

/** There is no limit: the model tells eight people apart, a person may add more. */
export function addSpeaker(note: VoiceNote, id = newId(), name: string | null = null): VoiceNote {
  const { speakers } = note.transcript
  if (speakers.some((speaker) => speaker.id === id)) return note
  return withTranscript(note, { speakers: [...speakers, { id, name }] })
}

/**
 * Makes two speakers one. `from` leaves the list, and everything it said points
 * to `into`, which keeps its own name or else takes over the other's.
 */
export function mergeSpeakers(note: VoiceNote, from: string, into: string): VoiceNote {
  const { speakers, turns, lanes } = note.transcript
  const gone = speakers.find((speaker) => speaker.id === from)
  if (from === into || !gone || !speakers.some((speaker) => speaker.id === into)) return note
  return withTranscript(note, {
    speakers: speakers
      .filter((speaker) => speaker !== gone)
      .map((speaker) =>
        speaker.id === into && speaker.name === null && gone.name !== null
          ? { ...speaker, name: gone.name }
          : speaker,
      ),
    turns: turns.map((turn) => (turn.speaker === from ? { ...turn, speaker: into } : turn)),
    lanes: joinLanes(
      lanes.map((lane) => (lane.speaker === from ? { ...lane, speaker: into } : lane)),
      into,
    ),
  })
}

function moveLanes(lanes: readonly Lane[], turn: Turn, speaker: string): readonly Lane[] {
  const { startMs, endMs } = turn
  const out: Lane[] = []
  for (const lane of lanes) {
    if (lane.speaker !== turn.speaker || lane.endMs <= startMs || lane.startMs >= endMs) {
      out.push(lane)
      continue
    }
    if (lane.startMs < startMs) out.push({ ...lane, endMs: startMs })
    out.push({
      ...lane,
      speaker,
      startMs: Math.max(lane.startMs, startMs),
      endMs: Math.min(lane.endMs, endMs),
    })
    if (lane.endMs > endMs) out.push({ ...lane, startMs: endMs })
  }
  return joinLanes(out, speaker)
}

/** In time order, with this speaker's overlapping stretches made one. */
function joinLanes(lanes: readonly Lane[], speaker: string): Lane[] {
  const out: Lane[] = []
  let last = -1
  for (const lane of [...lanes].sort((a, b) => a.startMs - b.startMs)) {
    const before = out[last]
    if (lane.speaker === speaker && before && lane.startMs <= before.endMs) {
      out[last] = { ...before, endMs: Math.max(before.endMs, lane.endMs) }
      continue
    }
    if (lane.speaker === speaker) last = out.length
    out.push(lane)
  }
  return out
}
