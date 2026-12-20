/**
 * An audio file becomes a note: a work folder that nobody finds until all of it is there,
 * the file of the person copied into it, and then its `note.json`.
 */
import type { FolderNote } from '@genoffice/voice-note'
import type { ImportState, VoiceBridge } from '@genoffice/mobile-bridge/voice'
import type { PhoneFolders } from './folders'

const LOOK_MS = 400

export interface OpenedSound {
  readonly session: string
  /** Part of the file could not be read. What could be is there. */
  readonly damaged: boolean
}

export class SoundOpening {
  private session: string | null = null
  private stopped = false

  constructor(
    private readonly bridge: VoiceBridge,
    private readonly folders: PhoneFolders,
  ) {}

  /** Null: the person chose none, or stopped it. Otherwise it rejects. Then nothing is left. */
  async run(
    note: Omit<FolderNote, 'kind'>,
    told: (state: ImportState) => void,
  ): Promise<OpenedSound | null> {
    const { bridge, folders } = this
    const whole: FolderNote = { ...note, kind: 'import' }
    const session = await folders.create({ ...whole, gone: true })
    this.session = session
    const look = setInterval(() => void bridge.importState().then(told, () => {}), LOOK_MS)
    try {
      const picked = this.stopped ? null : await bridge.importSound(session)
      const made = picked && !this.stopped ? await bridge.prepareSound(session) : null
      if (!picked || !made || this.stopped) return await this.leave(session)
      const { file, durationMs, damaged } = made
      const audio = [{ file, durationMs, originalName: picked.name }]
      await folders.writeNote(session, { ...whole, audio })
      return { session, damaged }
    } catch (error) {
      await this.leave(session)
      if (this.stopped) return null
      throw error
    } finally {
      clearInterval(look)
      this.session = null
    }
  }

  private async leave(session: string): Promise<null> {
    await this.bridge.removeFolder(session, 'folder').catch(() => {})
    return null
  }

  stop(): void {
    this.stopped = true
    if (this.session) void this.bridge.stopImport(this.session).catch(() => {})
  }
}
