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

/** A part of the sound, in its own time. */
export interface Span {
  startMs: number
  endMs: number
}

export interface Task {
  /** `dictate` is given its sound as it is said (`Input`), not as files. */
  step: 'voices' | 'words' | 'alike' | 'dictate'
  kit: string
  model: string
  threads: number
  tool: string
  /** The program that writes down speech, and what stands before its arguments. */
  ear: readonly string[]
  sounds: Sound[]
  durationMs: number
  fromMs: number
  gaps: number[]
  /** More sound is still to come: `voices` keeps what it has for the next task it is sent. */
  grows?: boolean
  /** One the model knows. The steps that tell voices apart do not ask. */
  language: string
  /** For the step `words`: who speaks when. Left out, the sound is heard as one voice. */
  stretches?: readonly Stretch[]
  /** For the step `alike`: pairs of voices, and the clips of each voice, put together from parts. */
  alike?: { pairs: [number, number][]; clips: Record<number, Span[][]>; pauseMs: number }
}

/** What is to be done; `Hosts` adds how much of the computer it may take when it starts. */
export type Work = Omit<Task, 'threads'>

/**
 * Two voices that were heard side by side: how many milliseconds went to each
 * voice of that short sound, `[its number, ms]`.
 */
export interface Comparison {
  kind: 'compared'
  /** The place in `alike.pairs`. */
  pair: number
  a: [number, number][]
  b: [number, number][]
}

/** What somebody is saying, as far as it was heard. It takes the place of the last one. */
export interface Saying {
  kind: 'saying'
  /** Heard once more in full: it hardly changes any more. */
  settled: string
  loose: string
}

/** What somebody said up to a pause. It does not change, and what is said next comes behind it. */
export interface Said {
  kind: 'said'
  text: string
}

/** What the step `dictate` is sent after its task: 16 kHz sound, and that no more is to come. */
export type Input = { kind: 'sound'; samples: Int16Array } | { kind: 'finish' }

export type Message =
  | { kind: 'progress'; atMs: number }
  | { kind: 'voices'; stretches: Stretch[] }
  | HeardText
  | Comparison
  | Saying
  | Said
  | { kind: 'end' }
  /** `why` is a short name, never a path or words of the sound. */
  | { kind: 'error'; code: 'model' | 'sound' | 'engine'; why: string }
