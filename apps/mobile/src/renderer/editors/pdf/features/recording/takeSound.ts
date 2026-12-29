/** The sound of a finished recording, out of the recorder's work folder. */
import { VOICE_PIECE_BYTES, type VoiceBridge } from '@genoffice/mobile-bridge/voice'
import { oneSound, type OneSound } from './oneSound'

/** Null: the recording got no sound. */
export async function takeSound(
  bridge: Pick<VoiceBridge, 'folders' | 'bytes'>,
  session: string,
): Promise<OneSound | null> {
  const folder = (await bridge.folders()).find(({ name }) => name === session)
  const sounds = (folder?.sounds ?? [])
    .filter(({ file, size }) => file.endsWith('.opus') && size > 0)
    // Numbered in the order they were recorded.
    .sort((a, b) => (a.file < b.file ? -1 : 1))
  const files: Uint8Array[] = []
  for (const { file, size } of sounds) {
    const bytes = new Uint8Array(size)
    for (let at = 0; at < size; at += VOICE_PIECE_BYTES) {
      const length = Math.min(VOICE_PIECE_BYTES, size - at)
      bytes.set(await bridge.bytes(`voice/sessions/${session}/${file}`, at, length), at)
    }
    files.push(bytes)
  }
  if (files.length === 0) return null
  const sound = oneSound(files)
  return sound.durationMs > 0 ? sound : null
}
