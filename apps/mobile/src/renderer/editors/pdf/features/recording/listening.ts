// Listening to a recording of the open PDF. Its sound lies in the PDF, and the player of an old
// phone does not know Ogg: it is put into the work folder of the voice notes, where the phone makes
// readable pieces of it (`SoundPieces`), and deleted from there when the listening ends. No React.
import { VOICE_PIECE_BYTES, voiceBridge, type VoiceBridge } from '@genoffice/mobile-bridge/voice'
import type { RecordingInfo } from '../../../../../../../pdf/src/shared/ipc'
import { Player } from '../../../../../../../voice/src/renderer/player/player'
import type { EditorHost } from '../../../editorKind'
import { SoundPieces } from '../../../voice/player/pieces'
import type { PdfEditSession } from '../../edit/editSession'
import { documentReadPassword } from '../../edit/readPassword'
import { takeSoundTurn } from '../../edit/soundTurn'

/** The name says only which kind of sound it is. */
const SOUND = 'sound.opus'

export interface ListeningView {
  readonly recording: RecordingInfo
  /** Null while its sound is fetched, and when it cannot be read. */
  readonly player: Player | null
  readonly failed: boolean
}

export interface DocumentListening {
  readonly subscribe: (listener: () => void) => () => void
  readonly getView: () => ListeningView | null
  /** Plays the recording from there; the one that is listened to already only goes there. */
  open(recording: RecordingInfo, fromMs?: number): Promise<void>
  readonly close: () => void
}

export function createDocumentListening(
  host: EditorHost,
  session: PdfEditSession,
): DocumentListening {
  const bridge: VoiceBridge = voiceBridge(host.client.transport)
  const listeners = new Set<() => void>()
  let view: ListeningView | null = null
  /** Lets go of what the listening of now holds. */
  let release: (() => void) | null = null

  const show = (next: ListeningView | null) => {
    view = next
    for (const listener of [...listeners]) listener()
  }

  const soundOf = async (id: string): Promise<Uint8Array> => {
    const added = session.store.getSnapshot().recordings?.added.find((r) => r.id === id)
    if (added) return added.bytes
    const model = session.getModel()
    const bytes = await session.services
      .engine()
      .readRecordingSound(model.originalBytes, id, documentReadPassword(model))
    if (!bytes) throw new Error('listening: the file has no such sound')
    return bytes
  }

  const close = () => {
    if (!view) return
    const letGo = release
    release = null
    show(null)
    letGo?.()
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getView: () => view,
    async open(recording, fromMs = 0) {
      if (view?.recording.id === recording.id && !view.failed) {
        view.player?.play(fromMs)
        return
      }
      const { voiceService } = await import('../../../voice/host/service')
      const { desk } = voiceService(host.client.transport)
      await desk.look()
      if (desk.view.live) {
        // the microphone would hear it
        host.showToast({ message: host.translate('voiceNotWhileRecording'), tone: 'error' })
        return
      }
      close()
      const ends: (() => void)[] = [takeSoundTurn(() => close())]
      let isOver = false
      release = () => {
        isOver = true
        for (const end of ends.splice(0).reverse()) end()
      }
      show({ recording, player: null, failed: false })
      let build: string | null = null
      try {
        const bytes = await soundOf(recording.id)
        if (isOver) return
        const file = await bridge.build()
        build = file
        for (let at = 0; at < bytes.length && !isOver; at += VOICE_PIECE_BYTES) {
          await bridge.addToBuild(file, bytes.subarray(at, at + VOICE_PIECE_BYTES))
        }
        if (isOver) return
        const { durationMs } = recording
        const pieces = new SoundPieces(
          [{ file: SOUND, startMs: 0, durationMs }],
          [],
          new Set([SOUND]),
          async (_, from, to) =>
            new Blob([await bridge.sound({ file, fromMs: from, toMs: to })], { type: 'audio/wav' }),
        )
        const player = new Player(pieces.sounds, durationMs)
        ends.push(() => {
          player.close()
          pieces.close()
          // one that stays is cleared away when the app starts
          void bridge.dropBuild(file).catch(() => {})
        })
        build = null
        show({ recording, player, failed: false })
        player.play(fromMs)
      } catch {
        if (!isOver) show({ recording, player: null, failed: true })
      } finally {
        if (build !== null) void bridge.dropBuild(build).catch(() => {})
      }
    },
    close,
  }
}
