/**
 * The microphone as 16 kHz numbers. The browser itself brings the sound to that
 * rate (an AudioContext of 16 kHz), and a track processor hands it over, so no
 * worklet script has to be loaded past the page's content policy.
 */
interface AudioFrame {
  readonly numberOfFrames: number
  copyTo(to: Float32Array, options: { planeIndex: number; format: 'f32-planar' }): void
  close(): void
}
declare const MediaStreamTrackProcessor: new (options: { track: MediaStreamTrack }) => {
  readable: ReadableStream<AudioFrame>
}

const RATE = 16_000
/** a tenth of a second at a time */
const PART = RATE / 10

export interface Microphone {
  close(): void
}

/**
 * Resolves when it is open. Sound comes a moment later: whoever speaks before
 * the first `onSamples` is not heard. `onLost`: the microphone was unplugged or
 * taken away.
 */
export async function openMicrophone(
  onSamples: (samples: Int16Array) => void,
  onLost: () => void,
): Promise<Microphone> {
  // Both take their time, the first time half a second each: so at once.
  const context = new AudioContext({ sampleRate: RATE })
  const stream = await navigator.mediaDevices
    .getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    })
    .catch((error: unknown) => {
      void context.close().catch(() => {})
      throw error
    })
  let isOpen = true
  let cancel = () => {}
  const close = () => {
    if (!isOpen) return
    isOpen = false
    for (const track of stream.getTracks()) track.stop()
    cancel()
    void context.close().catch(() => {})
  }
  try {
    const out = context.createMediaStreamDestination()
    out.channelCount = 1
    context.createMediaStreamSource(stream).connect(out)
    const reader = new MediaStreamTrackProcessor({
      track: out.stream.getAudioTracks()[0]!,
    }).readable.getReader()
    cancel = () => void reader.cancel().catch(() => {})
    stream.getAudioTracks()[0]!.addEventListener('ended', () => {
      if (isOpen) onLost()
    })
    void read(reader, onSamples, () => isOpen).catch(() => {
      if (isOpen) onLost()
    })
  } catch (error) {
    close()
    throw error
  }
  return { close }
}

async function read(
  reader: ReadableStreamDefaultReader<AudioFrame>,
  onSamples: (samples: Int16Array) => void,
  isOpen: () => boolean,
): Promise<void> {
  let part = new Int16Array(PART)
  let filled = 0
  while (isOpen()) {
    const { value: frame, done } = await reader.read()
    if (done) return
    const sound = new Float32Array(frame.numberOfFrames)
    frame.copyTo(sound, { planeIndex: 0, format: 'f32-planar' })
    frame.close()
    for (const x of sound) {
      part[filled++] = Math.max(-1, Math.min(1, x)) * 32767
      if (filled < PART) continue
      if (isOpen()) onSamples(part)
      part = new Int16Array(PART)
      filled = 0
    }
  }
}

/** How loud it is, from 0 to 1, so that quiet speech is seen as well. */
export function loudness(samples: Int16Array): number {
  let sum = 0
  for (const x of samples) sum += (x / 32768) ** 2
  const decibels = 10 * Math.log10(sum / Math.max(1, samples.length) + 1e-9)
  return Math.max(0, Math.min(1, (decibels + 58) / 50))
}
