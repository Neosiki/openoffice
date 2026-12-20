/** What a job says to the process that hears (host/run.mjs), and what it answers. */
import type { HeardText, Stretch } from '@genoffice/voice-note'

/** One file of a sound, or a part of a file. */
export interface Sound {
  path: string
  /** Where it begins in the whole. */
  startMs: number
  durationMs: number
  /** The first of its bytes in the file and how many there are: a sound inside a note. */
  at?: number
  length?: number
  /** Bare 16 kHz mono little-endian numbers. Anything else is read through `ieum-voice-tool`. */
  raw?: 's16' | 'f32'
}

export interface Task {
  step: 'voices' | 'words'
  kit: string
  model: string
  threads: number
  tool: string
  sounds: Sound[]
  durationMs: number
  fromMs: number
  gaps: number[]
  /** Null: the engine finds out. */
  language: string | null
}

export type Message =
  | { kind: 'progress'; atMs: number }
  | { kind: 'voices'; stretches: Stretch[] }
  | HeardText
  | { kind: 'end' }
  /** `why` is a short name, never a path or words of the sound. */
  | { kind: 'error'; code: 'model' | 'sound' | 'engine'; why: string }
