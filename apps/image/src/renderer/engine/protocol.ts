import type {
  ImageCommand,
  ImageErrorCode,
  ImageInfo,
  ImageSource,
  Pixels,
  SaveFormat,
} from '@genoffice/image-engine'

/** The picture as it stands now. `frame` is a finished bitmap: the page only draws it. */
export interface PictureState {
  info: ImageInfo
  frame: ImageBitmap
}

export interface OpenedPicture extends PictureState {
  source: ImageSource
}

/** A bitmap the page drew. Commands name it by its place in the list that travels with them. */
export type Drawn = Pixels

export interface EngineCalls {
  open(bytes: Uint8Array): OpenedPicture
  apply(label: string, commands: ImageCommand[], drawn: Drawn[]): PictureState
  undo(): PictureState
  redo(): PictureState
  /** The picture with `commands` applied but not kept, shrunk to `maxSide`. */
  preview(commands: ImageCommand[], maxSide: number): ImageBitmap
  isOpaque(): boolean
  encode(format: SaveFormat, quality: number, keepMetadata: boolean): Uint8Array
}

export type EngineCall = keyof EngineCalls

export interface EngineRequest {
  id: number
  call: EngineCall
  args: unknown[]
}

export interface EngineFailure {
  code: ImageErrorCode | 'crashed'
  message: string
  /** which command of the list was refused */
  index?: number
}

export type EngineReply = { id: number; value: unknown } | { id: number; failure: EngineFailure }
