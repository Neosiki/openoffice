/**
 * When in the recording something happens. The recorder says a few times a second how long the
 * recording is, and each answer is late by a moment that differs; a stroke wants the time at which
 * the pen went down.
 */

/** The answer that was the least late counts, and less and less: the two clocks drift apart. */
const FORGET_PER_MS = 0.0005

export class RecordingClock {
  /** The time of the recording less that of the device, while sound is recorded. */
  private ahead: number | null = null
  private toldAt = 0
  /**
   * Never goes back, so strokes stay in the order they were written in: what was read just before a
   * pause may be a little more than what the recorder counts at its end.
   */
  private reached = 0

  /** What the recorder says: how long the recording is, and whether it grows. */
  tell(durationMs: number, grows: boolean, now: number): void {
    if (!grows) {
      this.ahead = null
      this.reached = Math.max(this.reached, durationMs)
      return
    }
    const said = durationMs - now
    const kept = this.ahead === null ? said : this.ahead - (now - this.toldAt) * FORGET_PER_MS
    this.ahead = Math.max(said, kept)
    this.toldAt = now
  }

  /** Milliseconds into the recording; null while nothing is recorded, as during a pause. */
  read(now: number): number | null {
    if (this.ahead === null) return null
    this.reached = Math.max(this.reached, Math.round(this.ahead + now))
    return this.reached
  }
}
