import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  encodeBase64,
  FILE_HIDDEN_PIECE_BYTES,
  FILE_PIECE_BYTES,
  FILE_WHOLE_BYTES,
  FileContentDropped,
  withFileContent,
  type FileContentArgs,
} from '../src/file-content'
import { createMobileClient, type MobileTransport } from '../src/transport'

const bytesOf = (length: number) => {
  const bytes = new Uint8Array(length)
  for (let i = 0; i < length; i++) bytes[i] = (i * 31 + (i >> 9)) & 0xff
  return bytes
}

/** The native side in memory (`storage/parts.rs`): staged files, and what each command was given. */
function nativeSide(refuse: (command: string, nth: number) => unknown = () => null) {
  const staged = new Map<string, Uint8Array>()
  const asked: { command: string; args: Record<string, unknown> }[] = []
  let next = 0
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      asked.push({ command, args })
      const error = refuse(command, asked.filter((a) => a.command === command).length)
      if (error) throw error
      if (command === 'mobile_parts_begin') {
        const id = `f${++next}`
        staged.set(id, new Uint8Array())
        return { id } as T
      }
      if (command === 'mobile_parts_append') {
        const was = staged.get(String(args.id))!
        expect(args.offset).toBe(was.length)
        const piece = Buffer.from(String(args.chunkBase64), 'base64')
        staged.set(String(args.id), new Uint8Array(Buffer.concat([was, piece])))
        return { bytes: was.length + piece.length } as T
      }
      if (command === 'mobile_parts_discard') staged.delete(String(args.id))
      return { ok: true } as T
    },
    listen: async () => () => {},
  }
  const commands = () => asked.map((a) => a.command.replace('mobile_', ''))
  return { client: createMobileClient(transport), staged, asked, commands }
}

const native = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'toBase64')
afterEach(() => {
  vi.unstubAllGlobals()
  if (native) Object.defineProperty(Uint8Array.prototype, 'toBase64', native)
  else delete (Uint8Array.prototype as { toBase64?: unknown }).toBase64
})

describe('base64 of a file', () => {
  it('is the same by the web view and without it', () => {
    for (const length of [0, 1, 2, 3, 24_575, 24_576, 24_577, 100_000]) {
      const bytes = bytesOf(length)
      const expected = Buffer.from(bytes).toString('base64')
      delete (Uint8Array.prototype as { toBase64?: unknown }).toBase64
      expect(encodeBase64(bytes)).toBe(expected)
      Object.defineProperty(Uint8Array.prototype, 'toBase64', {
        configurable: true,
        value(this: Uint8Array) {
          return Buffer.from(this).toString('base64')
        },
      })
      expect(encodeBase64(bytes)).toBe(expected)
    }
  })
})

describe('the contents of a file on their way', () => {
  it('go with their command while they are small', async () => {
    for (const length of [0, 5, FILE_WHOLE_BYTES]) {
      const { client, commands } = nativeSide()
      const bytes = bytesOf(length)
      const given = await withFileContent(client, bytes, async (content) => content)
      expect(given).toEqual({ bytesBase64: Buffer.from(bytes).toString('base64') })
      expect(commands()).toEqual([])
    }
  })

  it('are put together piece by piece when they are more, to the last byte', async () => {
    for (const [length, pieces] of [
      [FILE_WHOLE_BYTES + 1, 4],
      [FILE_PIECE_BYTES * 5, 5],
      [FILE_PIECE_BYTES * 5 + 7, 6],
    ] as const) {
      const { client, staged, commands } = nativeSide()
      const bytes = bytesOf(length)
      await withFileContent(client, bytes, async ({ parts, bytesBase64 }) => {
        expect(bytesBase64).toBeUndefined()
        expect(parts!.bytes).toBe(length)
        expect(Buffer.compare(staged.get(parts!.id)!, bytes)).toBe(0)
      })
      expect(commands().filter((c) => c === 'parts_append')).toHaveLength(pieces)
      expect(staged.size).toBe(0)
    }
  })

  it('go in larger pieces while the app is behind others, also from the middle on', async () => {
    const page = { visibilityState: 'visible' }
    vi.stubGlobal('document', page)
    const { client, asked } = nativeSide((command, nth) => {
      if (command === 'mobile_parts_append' && nth === 2) page.visibilityState = 'hidden'
      return null
    })
    const bytes = bytesOf(FILE_PIECE_BYTES * 2 + FILE_HIDDEN_PIECE_BYTES * 2 + 5)
    await withFileContent(client, bytes, async () => {})
    const offsets = asked
      .filter((a) => a.command === 'mobile_parts_append')
      .map((a) => a.args.offset)
    const hidden = FILE_PIECE_BYTES * 2
    expect(offsets).toEqual([
      0,
      FILE_PIECE_BYTES,
      hidden,
      hidden + FILE_HIDDEN_PIECE_BYTES,
      hidden + FILE_HIDDEN_PIECE_BYTES * 2,
    ])
  })

  it('leave nothing behind when a piece or the command fails, and say what failed', async () => {
    const full = new Error('no room')
    const first = nativeSide((command, nth) =>
      command === 'mobile_parts_append' && nth === 2 ? full : null,
    )
    let used = false
    await expect(
      withFileContent(first.client, bytesOf(FILE_WHOLE_BYTES * 3), async () => (used = true)),
    ).rejects.toThrow('no room')
    expect(used).toBe(false)
    expect(first.staged.size).toBe(0)

    const second = nativeSide()
    await expect(
      withFileContent(second.client, bytesOf(FILE_WHOLE_BYTES * 2), async () => {
        throw full
      }),
    ).rejects.toThrow('no room')
    expect(second.staged.size).toBe(0)
  })

  it('end as soon as they are not wanted any more', async () => {
    const { client, staged, commands } = nativeSide()
    let asked = 0
    let used = false
    await expect(
      withFileContent(client, bytesOf(FILE_PIECE_BYTES * 5), async () => (used = true), {
        wanted: () => ++asked < 4,
      }),
    ).rejects.toBeInstanceOf(FileContentDropped)
    expect(used).toBe(false)
    expect(commands().filter((c) => c === 'parts_append')).toHaveLength(2)
    expect(staged.size).toBe(0)
  })

  it('are given to each command that takes them by their number alone', async () => {
    const { client, asked } = nativeSide()
    const send = (content: FileContentArgs) =>
      Promise.all([
        client.saveFileBytes('s', content.parts ?? content.bytesBase64),
        client.saveAsFileBytes({
          sessionId: 's',
          suggestedName: 'a.pdf',
          format: 'pdf',
          ...content,
          forbidSameTarget: true,
        }),
        client.shareFile({ sessionId: 's', suggestedName: 'a.pdf', mode: 'edited', ...content }),
        client.recoveryWrite({ docKey: 'k', format: 'pdf', title: 'a.pdf', ...content }),
      ])
    await withFileContent(client, bytesOf(FILE_WHOLE_BYTES * 2), send)
    const writes = asked.filter((a) => !a.command.startsWith('mobile_parts'))
    expect(writes).toHaveLength(4)
    for (const { args } of writes) {
      expect(args.parts).toEqual({ id: 'f1', bytes: FILE_WHOLE_BYTES * 2 })
      expect(args).not.toHaveProperty('bytesBase64')
    }
  })
})
