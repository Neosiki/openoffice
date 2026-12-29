/** A phone that reads handwriting: each line by how many strokes it has. */
import { VoicePhone } from './voicePhone'

export class HandwritingPhone extends VoicePhone {
  engine: 'mlkit' | 'vision' | null = 'mlkit'
  ready: string[] = ['ko']
  /** What a line of so many strokes says */
  says: Record<number, string[]> = {}
  /** How many strokes the lines had that were asked for */
  readonly linesAsked: number[] = []
  /** Holds the answers back until it is resolved. */
  gate: Promise<void> = Promise.resolve()
  /** The answer to a download: a word is a refusal. */
  download: (args: { tag: string; wifiOnly: boolean }) => Promise<string | null> = async () => null
  copied: string[] = []

  constructor() {
    super()
    const rest = this.transport.invoke
    this.transport.invoke = async <T>(command: string, args: Record<string, unknown> = {}) => {
      const answer = await this.hand(command, args)
      if (answer === undefined) return rest<T>(command, args)
      this.calls.push({ command, args })
      return answer as T
    }
  }

  private async hand(command: string, args: Record<string, unknown>): Promise<unknown> {
    if (command === 'mobile_handwriting_state')
      return { engine: this.engine, ready: [...this.ready], downloading: [] }
    if (command === 'mobile_handwriting_download') {
      const word = await this.download(args as { tag: string; wifiOnly: boolean })
      if (word) throw word
      this.ready.push(args.tag as string)
      return null
    }
    if (command === 'mobile_handwriting_recognize') {
      const count = (args.strokes as unknown[]).length
      this.linesAsked.push(count)
      await this.gate
      return { candidates: (this.says[count] ?? []).map((text) => ({ text })) }
    }
    if (command === 'mobile_clipboard_text') {
      this.copied.push(args.text as string)
      return 'ok'
    }
    return undefined
  }
}
