/**
 * The recovery copies and staged files of a phone in memory, by the rules of the native side
 * (`src-tauri/src/storage/recovery.rs`). It outlives the app that writes to it.
 */
import type { MobileTransport, RecoveryEntry } from '@genoffice/mobile-bridge/transport'
import { readPendingEdits } from '../../src/renderer/editors/pdf/edit'

type Args = Record<string, unknown>

interface EditsCopy {
  readonly copyId: string
  readonly document: Uint8Array
  edits: Uint8Array
  /** What the list shows, once a state is whole */
  title: string | null
}

const refuse = (messageKey: string) =>
  Object.assign(new Error(messageKey), { code: 'INTERNAL_ERROR', messageKey })
const bytesOf = (base64: unknown) => new Uint8Array(Buffer.from(String(base64), 'base64'))
const joined = (a: Uint8Array, b: Uint8Array) => new Uint8Array(Buffer.concat([a, b]))

export class RecoveryDevice {
  /** The copies that are a whole file */
  readonly files = new Map<string, { format: string; title: string; bytes: Uint8Array }>()
  readonly copies = new Map<string, EditsCopy[]>()
  readonly staged = new Map<string, Uint8Array>()
  readonly asked: { readonly command: string; readonly args: Args }[] = []
  /** Runs before a command is answered; throwing refuses it. */
  before: (command: string, args: Args) => void | Promise<void> = () => {}
  /** The document of a session as its file has it: what the native side copies by itself. */
  document: (sessionId: string) => Uint8Array | undefined = () => undefined
  private made = 0

  readonly transport: MobileTransport = {
    invoke: async <T>(command: string, args: Args = {}) => {
      const answer = await this.answer(command, args)
      return (answer === undefined ? { ok: true } : answer) as T
    },
    listen: async () => () => {},
  }

  count = (command: string) => this.asked.filter((a) => a.command === command).length

  /** The last whole copy of a document, as the app would open it. */
  whole(docKey: string): EditsCopy | undefined {
    return this.copies.get(docKey)?.find((copy) => copy.title !== null)
  }

  async pending(docKey: string) {
    const copy = this.whole(docKey)
    if (!copy) throw new Error(`no copy of ${docKey}`)
    return readPendingEdits(copy.edits)
  }

  list(): RecoveryEntry[] {
    const files = [...this.files].map(([docKey, { format, title, bytes }]) => ({
      docKey,
      format,
      title,
      updatedAt: 1,
      sizeBytes: bytes.length,
    }))
    const copies = [...this.copies.keys()].flatMap((docKey) => {
      const copy = this.whole(docKey)
      if (!copy) return []
      const { copyId, document, edits, title } = copy
      const documentBytes = document.length
      const sizeBytes = documentBytes + edits.length
      const both = { copyId, documentBytes }
      return [{ docKey, format: 'pdf', title, updatedAt: 1, sizeBytes, edits: both }]
    })
    return [...files, ...copies] as RecoveryEntry[]
  }

  discard(docKey: string): void {
    this.files.delete(docKey)
    this.copies.delete(docKey)
  }

  /** The answer to one of these commands; undefined: it is not one of them. */
  async answer(command: string, args: Args): Promise<unknown> {
    const docKey = String(args.docKey)
    if (!/^mobile_(parts|recovery)_/.test(command)) return undefined
    this.asked.push({ command, args })
    await this.before(command, args)
    switch (command) {
      case 'mobile_parts_begin':
        return this.stage(new Uint8Array())
      case 'mobile_parts_append':
        this.staged.set(
          String(args.id),
          joined(this.staged.get(String(args.id))!, bytesOf(args.chunkBase64)),
        )
        return {}
      case 'mobile_parts_discard':
        this.staged.delete(String(args.id))
        return {}
      case 'mobile_parts_copy_document': {
        const document = this.document(String(args.sessionId))
        if (!document) throw refuse('mobile.parts.documentChanged')
        return this.stage(document)
      }
      case 'mobile_recovery_list':
        return this.list()
      case 'mobile_recovery_write': {
        this.discard(docKey)
        const [format, title] = [String(args.format), String(args.title)]
        this.files.set(docKey, { format, title, bytes: this.content(args) })
        return { ok: true }
      }
      case 'mobile_recovery_read':
        return Buffer.from(this.files.get(docKey)!.bytes).toString('base64')
      case 'mobile_recovery_discard':
        this.discard(docKey)
        return { ok: true }
      case 'mobile_recovery_begin': {
        const copyId = `c${++this.made}`
        const copy = { copyId, document: this.content(args), edits: new Uint8Array(), title: null }
        // one before it that never came to a state goes
        const before = this.whole(docKey)
        this.copies.set(docKey, before ? [before, copy] : [copy])
        return { copyId }
      }
      case 'mobile_recovery_append': {
        const copy = this.copies.get(docKey)?.find((c) => c.copyId === args.copyId)
        if (!copy) throw refuse('mobile.recovery.unknownCopy')
        const offset = Number(args.offset)
        if (copy.edits.length < offset) throw refuse('mobile.recovery.outOfOrder')
        copy.edits = joined(copy.edits.slice(0, offset), bytesOf(args.chunkBase64))
        if (args.state) {
          copy.title = (args.state as { title: string }).title
          this.copies.set(docKey, [copy])
          this.files.delete(docKey)
        }
        return { bytes: copy.edits.length }
      }
      case 'mobile_recovery_read_document':
        return this.whole(docKey)!.document.slice().buffer
      case 'mobile_recovery_read_edits':
        return this.whole(docKey)!.edits.slice().buffer
      default:
        return undefined
    }
  }

  private stage(bytes: Uint8Array) {
    const id = `f${++this.made}`
    this.staged.set(id, bytes)
    return { id, bytes: bytes.length }
  }

  private content(args: Args): Uint8Array {
    if (args.bytesBase64 !== undefined) return bytesOf(args.bytesBase64)
    const { id } = args.parts as { id: string }
    const bytes = this.staged.get(id)
    if (!bytes) throw refuse('mobile.parts.unknown')
    this.staged.delete(id)
    return bytes
  }
}
