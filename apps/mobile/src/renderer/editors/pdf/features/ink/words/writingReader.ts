// What handwriting says, asked line by line and remembered while the app runs. It is not stored:
// a list of what somebody wrote would stay behind on the device when the document is deleted.
import { HandwritingRefusal, type HandwritingBridge } from '@genoffice/mobile-bridge/handwriting'
import type { WrittenLine } from './writtenLines'

/** The likeliest readings of a line. A word is found in any of them. */
const READINGS = 3
/** Lines remembered; a full notebook has a few thousand. */
const REMEMBERED = 6_000
/** One line the engine breaks on is left out. After so many in a row it is the engine. */
const FAILURES = 3

export class WritingReader {
  private readonly texts = new Map<string, readonly string[]>()
  private readonly asked = new Map<string, Promise<readonly string[]>>()

  constructor(private readonly engine: Pick<HandwritingBridge, 'recognize'>) {}

  private key = (tag: string, line: WrittenLine): string => `${tag} ${line.mark}`

  /** The readings of a line that was read before, the likeliest first; undefined: not read yet. */
  known(tag: string, line: WrittenLine): readonly string[] | undefined {
    return this.texts.get(this.key(tag, line))
  }

  /** None: it cannot be read. Rejects with the engine's refusal, which is not remembered. */
  read(tag: string, line: WrittenLine): Promise<readonly string[]> {
    const key = this.key(tag, line)
    const known = this.texts.get(key)
    if (known) return Promise.resolve(known)
    let running = this.asked.get(key)
    if (!running) {
      const { strokes, area } = line
      running = this.engine
        .recognize({ tag, strokes, area })
        .then(({ candidates }) => {
          const texts = candidates.map(({ text }) => text.trim()).filter((text) => text !== '')
          this.remember(key, [...new Set(texts)].slice(0, READINGS))
          return this.texts.get(key)!
        })
        .finally(() => this.asked.delete(key))
      this.asked.set(key, running)
    }
    return running
  }

  private remember(key: string, texts: readonly string[]): void {
    this.texts.set(key, texts)
    // The first in the map is the one that was read longest ago.
    if (this.texts.size > REMEMBERED) this.texts.delete(this.texts.keys().next().value!)
  }

  /**
   * Reads what was not read yet, the pages nearest to `nearPage` first, and tells after each line.
   * Ends early when `signal` stops it, and rejects when the engine cannot go on (no model, for one).
   */
  async readAll(
    tag: string,
    lines: readonly WrittenLine[],
    {
      nearPage,
      signal,
      onRead,
    }: { nearPage: number; signal: AbortSignal; onRead: (left: number) => void },
  ): Promise<void> {
    const away = (line: WrittenLine) => Math.abs(line.pageIndex - nearPage)
    const left = lines
      .filter((line) => this.known(tag, line) === undefined)
      .sort((a, b) => away(a) - away(b) || a.pageIndex - b.pageIndex)
    let failures = 0
    for (const [i, line] of left.entries()) {
      if (signal.aborted) return
      try {
        await this.read(tag, line)
        failures = 0
      } catch (error) {
        const isOfLine = error instanceof HandwritingRefusal && error.word === 'failed'
        if (!isOfLine || ++failures === FAILURES) throw error
      }
      if (!signal.aborted) onRead(left.length - 1 - i)
    }
  }
}
