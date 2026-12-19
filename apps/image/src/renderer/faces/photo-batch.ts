/** Many photos on their way through the face finder, and back into files. */
import type { ImageSource, SaveFormat } from '@genoffice/image-engine'
import type { ImagePhotosApi, PhotoFile } from '../../shared/photos-api'
import type { EngineClient } from '../engine/client'
import { coverEdit, marksOf, type Cover, type FaceMark } from './face-marks'

export type PhotoState = 'waiting' | 'finding' | 'ready' | 'unreadable' | 'moving'

export interface Photo extends PhotoFile {
  state: PhotoState
  /** of the file the marks belong to */
  version: string
  width: number
  height: number
  source: ImageSource | null
  thumb: ImageBitmap | null
  marks: readonly FaceMark[]
  /** the user has had it in view since its faces were found */
  seen: boolean
}

export interface SaveOutcome {
  saved: number
  failed: string[]
}

const THUMB_SIDE = 192
const QUALITY = 92

/** The format the result is written in: its own where that can be written. */
export function resultFormat(source: ImageSource): SaveFormat {
  const { format } = source
  return format === 'jpeg' || format === 'webp' ? format : 'png'
}

export class PhotoBatch {
  private photos: readonly Photo[] = []
  private finding = false
  private stopped = false
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly engine: Pick<EngineClient, 'call'>,
    private readonly files: ImagePhotosApi,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getPhotos = (): readonly Photo[] => this.photos

  add(files: readonly PhotoFile[]): void {
    const known = new Set(this.photos.map((photo) => photo.id))
    const fresh = files
      .filter((file) => !known.has(file.id))
      .map((file): Photo => ({
        ...file,
        state: 'waiting',
        version: '',
        width: 0,
        height: 0,
        source: null,
        thumb: null,
        marks: [],
        seen: false,
      }))
    if (fresh.length === 0) return
    this.set([...this.photos, ...fresh])
    void this.findAll()
  }

  remove(id: string): void {
    this.photos.find((photo) => photo.id === id)?.thumb?.close()
    this.set(this.photos.filter((photo) => photo.id !== id))
  }

  setMarks(id: string, marks: readonly FaceMark[]): void {
    this.change(id, { marks })
  }

  markSeen(id: string): void {
    const photo = this.photos.find((p) => p.id === id)
    if (photo?.state === 'ready' && !photo.seen) this.change(id, { seen: true })
  }

  /** The photos come out in their order, each a new file; `onStep` may stop the work by returning false. */
  async save(
    cover: Cover,
    keepMetadata: boolean,
    onStep: (done: number, total: number) => boolean,
  ): Promise<SaveOutcome> {
    const ready = this.photos.filter((photo) => photo.state === 'ready')
    const outcome: SaveOutcome = { saved: 0, failed: [] }
    for (const [done, photo] of ready.entries()) {
      if (!onStep(done, ready.length)) break
      const written = await this.saveOne(photo, cover, keepMetadata).catch((err) => {
        console.error('[image]', photo.name, err)
        return false
      })
      if (written) outcome.saved++
      else outcome.failed.push(photo.name)
    }
    return outcome
  }

  private async saveOne(photo: Photo, cover: Cover, keepMetadata: boolean): Promise<boolean> {
    const { id, version } = photo
    const { commands, drawn } = coverEdit(photo.marks, cover)
    const format = resultFormat(photo.source!)
    // nothing to cover and nothing to leave out: the photo keeps its quality
    if (commands.length === 0 && keepMetadata) {
      return this.files.write({ id, version, format, bytes: null })
    }
    const file = await this.files.read(id)
    // another photo under the same name: the covers would sit in the wrong places
    if (file?.version !== version) return false
    const bytes = await this.engine.call(
      'rewrite',
      file.bytes,
      commands,
      drawn,
      format,
      QUALITY,
      keepMetadata,
    )
    return this.files.write({ id, version, format, bytes })
  }

  stop(): void {
    this.stopped = true
    for (const photo of this.photos) photo.thumb?.close()
    this.listeners.clear()
  }

  private async findAll(): Promise<void> {
    if (this.finding) return
    this.finding = true
    for (;;) {
      const next = this.photos.find((photo) => photo.state === 'waiting')
      if (!next || this.stopped) break
      this.change(next.id, { state: 'finding' })
      const found = await this.find(next.id).catch((): Partial<Photo> => ({ state: 'unreadable' }))
      if (this.stopped || !this.photos.some((photo) => photo.id === next.id)) found.thumb?.close()
      else this.change(next.id, found)
    }
    this.finding = false
  }

  private async find(id: string): Promise<Partial<Photo>> {
    const file = await this.files.read(id)
    if (!file) return { state: 'unreadable' }
    const { version } = file
    const { width, height, source, faces, frame } = await this.engine.call(
      'scan',
      file.bytes,
      THUMB_SIDE,
    )
    return {
      // covering its first frame would leave the faces in all the others
      state: source.animated ? 'moving' : 'ready',
      version,
      width,
      height,
      source,
      thumb: frame,
      marks: marksOf(faces, { width, height }),
    }
  }

  private change(id: string, change: Partial<Photo>): void {
    this.set(this.photos.map((photo) => (photo.id === id ? { ...photo, ...change } : photo)))
  }

  private set(photos: readonly Photo[]): void {
    this.photos = photos
    for (const listener of this.listeners) listener()
  }
}
