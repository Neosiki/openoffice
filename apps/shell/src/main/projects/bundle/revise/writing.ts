/** Writes the changes a file takes, and finds out which ones it does not take */
import { createHash } from 'node:crypto'
import { LineRefused } from '../files/lines/types'
import { CANNOT_WRITE, REFUSALS, type Step } from './steps'
import type { OpenDocument } from './view'
import { lineSteps, NotProven, writeSteps, type Written } from './write'

export const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex')

/** After so many changes a file does not take, the file is what is wrong */
const MOST_TRIES = 60

export interface Refused {
  step: Step
  /** For the AI */
  reason: string
}

/** Writes the steps a file takes, and finds out which ones it does not */
export class Writing {
  readonly refused: Refused[] = []
  /** Steps that could be written only together with the words beside them */
  private readonly whole = new Set<Step>()

  constructor(
    private readonly document: OpenDocument,
    public steps: readonly Step[],
  ) {}

  write(): Written | null {
    for (let tries = 0; this.steps.length > 0; tries++) {
      try {
        return writeSteps(this.document, this.steps, this.whole)
      } catch (error) {
        if (error instanceof NotProven || tries >= MOST_TRIES) throw error
        this.give(this.failing(error))
      }
    }
    return null
  }

  private give({ step, reason }: Refused): void {
    if (step.kind === 'text' && !this.whole.has(step)) {
      this.whole.add(step)
      return
    }
    this.refused.push({ step, reason })
    this.steps = this.steps.filter((other) => other !== step)
  }

  /** A format names a line it cannot add or remove, but no text it cannot write */
  private failing(error: unknown): Refused {
    if (error instanceof LineRefused) {
      const step = lineSteps(this.steps)[error.edit]
      if (step) return { step, reason: REFUSALS[error.why] }
    }
    // the shortest beginning that cannot be written ends with it
    let [fits, fails] = [0, this.steps.length]
    while (fails - fits > 1) {
      const middle = (fits + fails) >> 1
      try {
        writeSteps(this.document, this.steps.slice(0, middle), this.whole)
        fits = middle
      } catch (other) {
        if (other instanceof NotProven) throw other
        fails = middle
      }
    }
    return { step: this.steps[fails - 1]!, reason: CANNOT_WRITE }
  }
}
