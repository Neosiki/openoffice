/**
 * What one answer of the AI does to the note. All of it is one step of the note's
 * history, so that one undo takes it back, by the card under the answer as well as
 * with the keys.
 */
import type { VoiceNote } from '@genoffice/voice-note'
import type { OpenNote } from '../note/open-note'

export interface NoteAiHost {
  open: OpenNote
  /** the name of the note */
  title: string
  readOnly: boolean
  /** the answer whose changes are marked on the note */
  marked: AiRun | null
  onMark(run: AiRun | null): void
}

let runs = 0

export class AiRun {
  /** how many corrections and names */
  places = 0
  /** The text of every turn that was corrected, as it was before. */
  readonly before = new Map<string, string>()
  /** What everybody was called who got another name; null for a number. */
  readonly names = new Map<string, string | null>()
  private readonly group = `ai ${++runs}`
  private left: VoiceNote | null = null
  /** Somebody else changed the note in between, so it is more than one step. */
  private apart = false

  edit(host: NoteAiHost, next: VoiceNote, places: number): void {
    const { note } = host.open
    if (this.left !== null && note !== this.left) this.apart = true
    const texts = new Map(note.transcript.turns.map(({ id, text }) => [id, text]))
    for (const { id, text } of next.transcript.turns) {
      const was = texts.get(id)
      if (was !== undefined && was !== text && !this.before.has(id)) this.before.set(id, was)
    }
    const names = new Map(note.transcript.speakers.map(({ id, name }) => [id, name]))
    for (const { id, name } of next.transcript.speakers) {
      const was = names.get(id)
      if (was !== undefined && was !== name && !this.names.has(id)) this.names.set(id, was)
    }
    host.open.edit(next, this.group)
    this.left = host.open.note
    this.places += places
    host.onMark(this)
  }

  /** False, with nothing changed, when the note has changed since. */
  takeBack(host: NoteAiHost): boolean {
    if (this.apart || host.open.note !== this.left) return false
    host.open.undoStep()
    host.onMark(null)
    return true
  }
}
