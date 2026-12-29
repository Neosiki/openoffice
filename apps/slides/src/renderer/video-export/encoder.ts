/**
 * MP4 writer on WebCodecs, muxed by mp4-muxer and streamed to the file the main process holds
 * open: nothing of the finished file is kept in memory. H.264 and AAC, which everything plays;
 * where the system has no encoder for one (Linux), VP9 and Opus take its place.
 */
import { Muxer, StreamTarget } from 'mp4-muxer'
import { AUDIO_RATE } from './sound'

const KEYFRAME_SECONDS = 2
const MAX_QUEUE = 8

export interface Mp4WriterOptions {
  /** the file, as videoFileOpen named it */
  fileId: number
  width: number
  height: number
  fps: number
  /** Add a stereo track */
  audio: boolean
}

export class EncoderUnsupportedError extends Error {}

type VideoChoice = { config: VideoEncoderConfig; codec: 'avc' | 'vp9' }
type AudioChoice = { config: AudioEncoderConfig; codec: 'aac' | 'opus' }

/** From the most capable to the least; the level has to reach the size of the picture. */
const codecsFor = (pixels: number): string[] =>
  pixels > 1920 * 1088 * 1.4
    ? ['avc1.640033', 'avc1.4D4033', 'vp09.00.51.08']
    : ['avc1.64002A', 'avc1.4D402A', 'avc1.42E02A', 'vp09.00.41.08']

/** Bits for each pixel of each frame: slides hold still, so this is spent on what moves */
const BITS_PER_PIXEL = 0.13

async function pickVideo({ width, height, fps }: Mp4WriterOptions): Promise<VideoChoice> {
  const bitrate = Math.round(Math.max(1_500_000, width * height * fps * BITS_PER_PIXEL))
  for (const name of codecsFor(width * height)) {
    const avc = name.startsWith('avc1')
    const config: VideoEncoderConfig = {
      codec: name,
      width,
      height,
      bitrate,
      framerate: fps,
      latencyMode: 'quality',
      ...(avc ? { avc: { format: 'avc' as const } } : {}),
    }
    const answer = await VideoEncoder.isConfigSupported(config).catch(() => null)
    if (answer?.supported) return { config, codec: avc ? 'avc' : 'vp9' }
  }
  throw new EncoderUnsupportedError('no video encoder')
}

async function pickAudio(): Promise<AudioChoice | null> {
  for (const [name, codec] of [
    ['mp4a.40.2', 'aac'],
    ['opus', 'opus'],
  ] as const) {
    const config = { codec: name, sampleRate: AUDIO_RATE, numberOfChannels: 2, bitrate: 192_000 }
    const answer = await AudioEncoder.isConfigSupported(config).catch(() => null)
    if (answer?.supported) return { config, codec }
  }
  return null
}

const drained = (encoder: VideoEncoder | AudioEncoder): Promise<void> =>
  encoder.encodeQueueSize <= MAX_QUEUE
    ? Promise.resolve()
    : new Promise((resolve) => encoder.addEventListener('dequeue', () => resolve(), { once: true }))

export class Mp4Writer {
  private writes: Promise<void> = Promise.resolve()
  private failure: unknown = null
  private frames = 0
  /** Samples of sound added so far */
  audioSamples = 0
  private readonly muxer: Muxer<StreamTarget>
  private readonly video: VideoEncoder
  private readonly audio: AudioEncoder | null

  private constructor(
    private readonly opts: Mp4WriterOptions,
    video: VideoChoice,
    audio: AudioChoice | null,
  ) {
    const error = (e: unknown) => (this.failure ??= e)
    this.muxer = new Muxer({
      target: new StreamTarget({
        chunked: true,
        chunkSize: 1 << 20,
        onData: (data, position) => this.enqueueWrite(data, position),
      }),
      video: { codec: video.codec, width: opts.width, height: opts.height, frameRate: opts.fps },
      ...(audio
        ? { audio: { codec: audio.codec, sampleRate: AUDIO_RATE, numberOfChannels: 2 } }
        : {}),
      fastStart: false,
    })
    this.video = new VideoEncoder({
      output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta),
      error,
    })
    this.video.configure(video.config)
    this.audio =
      audio &&
      new AudioEncoder({ output: (chunk, meta) => this.muxer.addAudioChunk(chunk, meta), error })
    if (audio) this.audio!.configure(audio.config)
  }

  static async create(opts: Mp4WriterOptions): Promise<Mp4Writer> {
    return new Mp4Writer(opts, await pickVideo(opts), opts.audio ? await pickAudio() : null)
  }

  get hasAudio(): boolean {
    return this.audio != null
  }

  private enqueueWrite(data: Uint8Array, position: number): void {
    // The muxer reuses its buffer: copy before the IPC call is scheduled
    const copy = data.slice()
    const id = this.opts.fileId
    this.writes = this.writes
      .then(() => window.slidesApi.videoFileWrite({ id, data: copy, position }))
      .catch((e) => {
        this.failure ??= e
      })
  }

  private throwIfFailed(): void {
    if (this.failure)
      throw this.failure instanceof Error ? this.failure : new Error(String(this.failure))
  }

  /** Append one frame; `canvas` must be the output size. */
  async addFrame(canvas: HTMLCanvasElement): Promise<void> {
    this.throwIfFailed()
    await drained(this.video)
    const { fps } = this.opts
    const at = (n: number) => Math.round((n * 1_000_000) / fps)
    const frame = new VideoFrame(canvas, {
      timestamp: at(this.frames),
      duration: at(this.frames + 1) - at(this.frames),
    })
    try {
      this.video.encode(frame, { keyFrame: this.frames % (fps * KEYFRAME_SECONDS) === 0 })
    } finally {
      frame.close()
    }
    this.frames++
    // what a slow disk has yet to take must not pile up
    if (this.frames % (fps * KEYFRAME_SECONDS) === 0) await this.writes
  }

  /** Append sound at AUDIO_RATE; consecutive calls are laid end to end. */
  async addAudio(channels: readonly [Float32Array, Float32Array]): Promise<void> {
    const samples = channels[0].length
    if (!this.audio || samples === 0) return
    this.throwIfFailed()
    await drained(this.audio)
    const data = new Float32Array(samples * 2)
    data.set(channels[0], 0)
    data.set(channels[1], samples)
    const sound = new AudioData({
      format: 'f32-planar',
      sampleRate: AUDIO_RATE,
      numberOfFrames: samples,
      numberOfChannels: 2,
      timestamp: Math.round((this.audioSamples * 1_000_000) / AUDIO_RATE),
      data,
    })
    try {
      this.audio.encode(sound)
    } finally {
      sound.close()
    }
    this.audioSamples += samples
  }

  async finish(): Promise<void> {
    await this.video.flush()
    await this.audio?.flush()
    this.throwIfFailed()
    this.muxer.finalize()
    this.video.close()
    this.audio?.close()
    await this.writes
    this.throwIfFailed()
  }

  /** Stops; the file is the caller's to throw away. */
  async abort(): Promise<void> {
    for (const encoder of [this.video, this.audio])
      if (encoder && encoder.state !== 'closed') encoder.close()
    await this.writes
  }
}
