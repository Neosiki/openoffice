/**
 * What a recorder and the app say to each other, as the app sees it. The
 * description of the whole is at the top of `native/recorder/src/channel.rs`.
 */

export interface Microphone {
  id: string
  name: string
}

export type RecordingState =
  | 'recording'
  | 'paused'
  /** no sound comes in: no microphone works, or the system holds it */
  | 'waiting-microphone'
  /** phones only */
  | 'waiting-user'
  /** the computer slept for long, and the person has to say how to go on */
  | 'asking'
  | 'finished'

/** Later versions may know more of them. */
export type GapReason =
  'pause' | 'call' | 'microphone' | 'sleep' | 'recorder' | 'system' | (string & {})

export type FinishReason =
  | 'person'
  /** the app was gone for ten minutes */
  | 'app-absent'
  /** the disk is full, or takes nothing any more */
  | 'disk'
  /** the computer is shutting down, or the person is signing out */
  | 'system'
  /** ended after a crash, not by a recorder */
  | 'recovered'

/** Something the person should know. */
export type Notice =
  /** Recording went on after a long break: keep it, or cut it off there? */
  | { type: 'ask-after-break'; confirmFromMs: number; reason: GapReason; lengthMs: number }
  /** Go on with `resume()`, or end with `finish()`. Nothing is recorded meanwhile. */
  | { type: 'ask-after-sleep'; lengthMs: number }
  /** Comes once and is not among the status' notices. */
  | { type: 'switched'; device: Microphone }
  | { type: 'no-microphone' }
  | { type: 'microphone-not-allowed' }
  | { type: 'not-recording'; reason: GapReason; lengthMs: number }
  | { type: 'no-sound' }
  | { type: 'no-speech' }
  | { type: 'paused-long' }
  | { type: 'disk-low' }
  | { type: 'cannot-write' }

export interface PowerStatus {
  /**
   * The system has agreed not to go to sleep by itself. While sound is recorded,
   * `false` is worth telling the person: the recording may stop. It is also
   * `false` while nothing is recorded, as in a pause.
   */
  awake: boolean
  battery: boolean
  /** this computer would sleep on battery without its screen */
  screenKeptOn: boolean
}

export interface RecordingStatus {
  state: RecordingState
  /** it has ended, and the last of it is still on its way to the disk */
  saving: boolean
  durationMs: number
  /** the loudest sample since the last status, 0 to 1 */
  level: number
  noSound: boolean
  microphone: Microphone | null
  openGap: { atMs: number; reason: GapReason; since: string } | null
  confirmFromMs: number | null
  /** everything the person was told that is still true */
  notices: Notice[]
  power: PowerStatus
}

export interface Finished {
  reason: FinishReason
  /** every sample is on disk; false only when the system ended it in a hurry */
  complete: boolean
}

export type Command =
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'finish' }
  | { type: 'keep-recording'; confirmFromMs: number }
  | { type: 'discard-and-finish'; confirmFromMs: number }
  | { type: 'leave' }

export type RefusedWhy = 'wrong-session' | 'unknown' | 'finished' | 'out-of-date'

export type RecorderMessage =
  | {
      type: 'attached'
      protocol: number
      session: string
      pid: number
      /** what the person chose; null is the system's own choice */
      microphone: string | null
      status: RecordingStatus
    }
  | { type: 'status'; status: RecordingStatus }
  | { type: 'notice'; notice: Notice }
  | { type: 'done'; id: number | null }
  | { type: 'refused'; id: number | null; why: RefusedWhy }
  | ({ type: 'finished' } & Finished)
