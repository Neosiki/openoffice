import type { MobileClient } from '../transport'

export interface SpeechVoice {
  readonly id: string
  /** As the phone calls it. On Android that is a technical name, like `ko-kr-x-ism-local`. */
  readonly name: string
  /** BCP-47, like `ko-KR`. */
  readonly lang: string
  /** Higher is better. Only voices of the same phone can be compared. */
  readonly quality: number
  /** What the phone itself takes for this language. */
  readonly preferred: boolean
}

export interface SpeechVoices {
  /** Who reads: the engine that is chosen in the phone's settings. Null: the phone has none. */
  readonly engine: { readonly id: string; readonly name: string } | null
  /** Only voices that are on the phone and need no network. */
  readonly voices: readonly SpeechVoice[]
  /** The longest text that the phone takes at once, in UTF-16 units. */
  readonly maxText: number
}

/** A part of the text, as the phone gets it. */
export interface SpeechPiece {
  /** Names it in the signals. */
  readonly n: number
  readonly text: string
  /** The id of a voice. */
  readonly voice: string
  /** 1 is the normal speed. */
  readonly rate: number
}

const REFUSALS = [
  /** A voice note is being recorded. */
  'recording',
  /** A call or another app has the sound. */
  'busy',
  /** The app is not in front. */
  'background',
  'no-engine',
  /** The voice is not on the phone, or needs the network. */
  'no-voice',
  /** A newer run came before it. */
  'late',
  'failed',
] as const

/** Why the phone did not read. */
export type SpeechRefusalWord = (typeof REFUSALS)[number]

export class SpeechRefusal extends Error {
  constructor(readonly word: SpeechRefusalWord) {
    super(`speech: ${word}`)
    this.name = 'SpeechRefusal'
  }
}

/** What the phone tells while it reads. `run` is the one given to `speak`. */
export type SpeechSignal =
  | { readonly type: 'start' | 'done'; readonly run: number; readonly n: number }
  | {
      readonly type: 'range'
      readonly run: number
      readonly n: number
      /** In the piece's text. */
      readonly start: number
      readonly end: number
    }
  /** It stopped by itself and dropped what it had been given. */
  | {
      readonly type: 'halt'
      readonly run: number
      readonly why: 'background' | 'interrupted' | 'unplugged' | 'recording' | 'no-voice' | 'failed'
    }
  /** What interrupted it is over. */
  | { readonly type: 'again'; readonly run: number }

/** The window event that carries a `SpeechSignal`. */
export const SPEECH_EVENT = 'ieum:speech'

export type SpeechBridge = ReturnType<typeof speechBridge>

/** The native side as it is. A screen uses `SpeechReader`. */
export function speechBridge({ transport }: Pick<MobileClient, 'transport'>) {
  const ask = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    try {
      return await transport.invoke<T>(command, args)
    } catch (error) {
      throw new SpeechRefusal(REFUSALS.find((word) => word === error) ?? 'failed')
    }
  }
  return {
    /** Looks anew each time: the person may have installed one, or chosen another engine. */
    voices: () => ask<SpeechVoices>('mobile_speech_voices'),
    /**
     * Reads the pieces after those of the same run. A higher run drops everything before it. What
     * comes after the run has ended is dropped without a refusal, since a `halt` says why it ended.
     */
    speak: (run: number, pieces: readonly SpeechPiece[]) =>
      ask<null>('mobile_speech_speak', { run, pieces }),
    /** Ends this run and all before it, also what is still on its way. */
    stop: (run: number) => ask<null>('mobile_speech_stop', { run }),
    onSignal: (hear: (signal: SpeechSignal) => void): (() => void) => {
      const listener = (event: Event) => hear((event as CustomEvent<SpeechSignal>).detail)
      window.addEventListener(SPEECH_EVENT, listener)
      return () => window.removeEventListener(SPEECH_EVENT, listener)
    },
  }
}
