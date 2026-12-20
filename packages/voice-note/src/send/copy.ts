import type { ByteSink, ByteSource } from '../file/bytes'
import type { OpenedNote } from '../file/read-note'
import { writeNote } from '../file/write-note'
import { newNoteId } from '../model/ids'
import type { VoiceNote } from '../model/types'
import { withoutSound } from '../ops/sound'

export interface SendChoice {
  sound: boolean
  /** Marks and memos. */
  items: boolean
}

/**
 * Writes a copy of a note to give to someone else; the note itself does not
 * change. Entries this version does not know may hold the very thing that was
 * left out, so they only go along when everything does.
 */
export function writeNoteToSend(options: {
  note: VoiceNote
  choice: SendChoice
  base?: OpenedNote | null
  sounds?: ReadonlyMap<string, ByteSource>
  sink: ByteSink
}): Promise<void> {
  const { note, choice, ...rest } = options
  return writeNote({
    ...rest,
    note: copyOf(note, choice),
    keepUnknown: choice.sound && choice.items,
  })
}

function copyOf(note: VoiceNote, choice: SendChoice): VoiceNote {
  const { manifest, transcript, notes } = choice.sound ? note : withoutSound(note)
  const cannotGoOn = !choice.sound && transcript.state === 'partial'
  return {
    // Another note with its own id, so that the sender's unfinished work is
    // never matched to the copy.
    manifest: { ...manifest, id: newNoteId() },
    transcript: cannotGoOn ? { ...transcript, state: 'stopped' } : transcript,
    // Built from nothing rather than by emptying the list, for the same reason
    // as the unknown entries.
    notes: choice.items ? notes : { version: 1, items: [], gaps: notes.gaps },
  }
}
