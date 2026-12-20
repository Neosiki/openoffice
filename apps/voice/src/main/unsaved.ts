/**
 * The recordings that are in no note file yet. They stay until a person saves or
 * deletes them, however long that takes; nothing here looks at their age.
 */
import { basename } from 'node:path'
import { rescueChanges } from './kept-changes'
import { isHeld, type VoiceTool } from './voice-tool'
import type { FolderNote, WorkFolders } from './work-folders'

export interface UnsavedRecording {
  /** what to open: `createVoiceView({ session })` */
  session: string
  createdAt: string
  /**
   * Of everything that is not saved, with what was recorded onto it since. Null:
   * a recorder may still be at work in it. It is being looked into and cannot be
   * deleted yet.
   */
  durationMs: number | null
  bytes: number
  /** The recordings in it. More than one: deleting deletes them all, so say so. */
  parts: number
  /** The note file it was added to, without the path. Null: a note of its own. */
  addedTo: string | null
}

/**
 * `held`: a recorder may still be at work in it. `has-changes`: what a person
 * changed in the note would be lost as well. Either way nothing was deleted.
 */
export type Deleted = 'deleted' | 'held' | 'has-changes'

interface Folder {
  name: string
  note: FolderNote
}

/** Folders that belong together, the first one first. */
function groups(folders: readonly Folder[]): Folder[][] {
  const byNote = new Map<string, Folder[]>()
  const names = new Set(folders.map(({ name }) => name))
  for (const folder of folders) {
    const { name, note } = folder
    if (note.savedPath !== null || note.kind === 'transcribe') continue
    const { base } = note
    const key =
      !base || ('sessionId' in base && !names.has(base.sessionId))
        ? name
        : 'sessionId' in base
          ? base.sessionId
          : `${base.path}\n${note.id}`
    byNote.set(key, [...(byNote.get(key) ?? []), folder])
  }
  const from = ({ note }: Folder): number => note.base?.appendFromMs ?? 0
  return [...byNote.values()].map((group) => group.sort((a, b) => from(a) - from(b)))
}

/** A recorder that just ended leaves its folder in a moment. */
const LEAVES_WITHIN_MS = 2_000

export class UnsavedRecordings {
  /**
   * @param isLive that recording runs, and is none of these
   * @param isSearching one may run in a folder nobody knows
   */
  constructor(
    private readonly folders: WorkFolders,
    private readonly tool: VoiceTool,
    private readonly isLive: (session: string) => boolean,
    private readonly isSearching: () => boolean,
  ) {}

  async list(): Promise<UnsavedRecording[]> {
    const found: UnsavedRecording[] = []
    for (const group of await this.groups()) {
      const durationMs = await this.lengthOfAll(group)
      const bytes = await Promise.all(group.map(({ name }) => this.folders.soundBytes(name)))
      const { name, note } = group[0]!
      // One that cannot be measured is listed for its bytes.
      if (durationMs === 0 && bytes.every((size) => size === 0)) continue
      found.push({
        session: name,
        createdAt: note.createdAt,
        durationMs,
        bytes: bytes.reduce((sum, size) => sum + size, 0),
        parts: group.length,
        addedTo: note.base && 'path' in note.base ? basename(note.base.path) : null,
      })
    }
    return found.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  /**
   * [Delete] in the list, after the person was asked. The note it was added to
   * stays, with what was changed in it since. `alsoChanges`: the person knows that
   * those go too.
   */
  async delete(session: string, alsoChanges = false): Promise<Deleted> {
    const group = (await this.groups()).find(([first]) => first!.name === session) ?? []
    if ((await this.lengthOfAll(group)) === null) return 'held'
    const rescued = await rescueChanges(this.folders, group).catch(() => false)
    if (!rescued && !alsoChanges) return 'has-changes'
    // The newest first: what is left after a crash is still a whole note.
    for (const { name } of group.reverse()) await this.folders.discard(name)
    return 'deleted'
  }

  /** Without the note that is being recorded onto right now. */
  private async groups(): Promise<Folder[][]> {
    return groups(await this.folders.list()).filter(
      (group) => !group.some(({ name }) => this.isLive(name)),
    )
  }

  private async lengthOfAll(group: readonly Folder[]): Promise<number | null> {
    const lengths = await Promise.all(group.map((folder) => this.lengthOf(folder)))
    return lengths.reduce<number | null>(
      (sum, length) => (sum === null || length === null ? null : sum + length),
      0,
    )
  }

  private async lengthOf({ name, note }: Folder): Promise<number | null> {
    if (note.kind === 'import') {
      return (note.audio ?? []).reduce((sum, { durationMs }) => sum + durationMs, 0)
    }
    const finished = await this.folders.finishedLength(name)
    if (finished !== null) return finished
    if (this.isSearching()) return null
    return this.tool.recover(this.folders.dir(name), LEAVES_WITHIN_MS).then(
      ({ durationMs }) => durationMs,
      (error) => (isHeld(error) ? null : 0),
    )
  }
}
