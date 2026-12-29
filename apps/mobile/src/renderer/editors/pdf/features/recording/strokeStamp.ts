// Where the writing layers ask for the time of a stroke, as the pen goes down. Apart from the
// recorder, so that a page layer does not load it.

/** The recording that runs, and the time in it (ms) */
export interface RecordingStamp {
  readonly id: string
  readonly ms: number
}

/** By the services of the open document */
const stamps = new WeakMap<object, () => RecordingStamp | null>()

export const setStrokeStamp = (services: object, stamp: () => RecordingStamp | null): void =>
  void stamps.set(services, stamp)

/** Undefined where nothing can be recorded. */
export const strokeStamp = (services: object): (() => RecordingStamp | null) | undefined =>
  stamps.get(services)
