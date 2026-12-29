import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FILE_HIDDEN_PIECE_BYTES,
  FILE_PIECE_BYTES,
  FILE_WHOLE_BYTES,
  FileContentDropped,
} from '../src/file-content'
import {
  appendRecoveryEdits,
  beginRecoveryEdits,
  DOCUMENT_COPY_WAIT_MS,
  isUnknownRecoveryCopy,
  readRecoveryDocument,
  readRecoveryEdits,
} from '../src/recovery-edits'
import { createMobileClient, type MobileTransport } from '../src/transport'

const bytesOf = (length: number) => {
  const bytes = new Uint8Array(length)
  for (let i = 0; i < length; i++) bytes[i] = (i * 31 + (i >> 9)) & 0xff
  return bytes
}
const equal = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0
const refused = (messageKey: string) => ({ code: 'INVALID_ARGUMENT', messageKey })

interface Asked {
  readonly command: string
  readonly args: Record<string, unknown>
}

/** The native side in memory: `storage/parts.rs` and `storage/recovery.rs`, one document's copy. */
function nativeSide(
  file: Uint8Array,
  on: (asked: Asked, nth: number) => unknown = () => undefined,
) {
  const staged = new Map<string, Uint8Array>()
  const asked: Asked[] = []
  let next = 0
  let copy: { id: string; document: Uint8Array; log: Uint8Array; states: number } | null = null
  const join = (a: Uint8Array, b: Uint8Array) => new Uint8Array(Buffer.concat([a, b]))
  const decode = (text: unknown) => new Uint8Array(Buffer.from(String(text), 'base64'))
  const answer = ({ command, args }: Asked): unknown => {
    const id = String(args.id)
    switch (command) {
      case 'mobile_parts_begin':
        staged.set(`f${++next}`, new Uint8Array())
        return { id: `f${next}` }
      case 'mobile_parts_append':
        expect(args.offset).toBe(staged.get(id)!.length)
        staged.set(id, join(staged.get(id)!, decode(args.chunkBase64)))
        return { bytes: staged.get(id)!.length }
      case 'mobile_parts_copy_document':
        staged.set(`f${++next}`, file)
        return { id: `f${next}`, bytes: file.length }
      case 'mobile_parts_discard':
        staged.delete(id)
        return { ok: true }
      case 'mobile_recovery_begin': {
        const parts = args.parts as { id: string; bytes: number } | undefined
        const document = parts ? staged.get(parts.id)! : decode(args.bytesBase64)
        if (parts) {
          expect(document.length).toBe(parts.bytes)
          staged.delete(parts.id)
        }
        copy = { id: `c${++next}`, document, log: new Uint8Array(), states: 0 }
        return { copyId: copy.id }
      }
      case 'mobile_recovery_append':
        if (copy?.id !== args.copyId) throw refused('mobile.recovery.unknownCopy')
        if (copy!.log.length < Number(args.offset)) throw refused('mobile.recovery.outOfOrder')
        copy!.log = join(copy!.log.subarray(0, Number(args.offset)), decode(args.chunkBase64))
        if (args.state) copy!.states += 1
        return { bytes: copy!.log.length }
      case 'mobile_recovery_read_document':
        return copy!.document.slice().buffer
      case 'mobile_recovery_read_edits':
        return copy!.log.slice().buffer
    }
    throw new Error(`no such command: ${command}`)
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      const call = { command, args }
      asked.push(call)
      await on(call, asked.filter((a) => a.command === command).length)
      return answer(call) as T
    },
    listen: async () => () => {},
  }
  return {
    client: createMobileClient(transport),
    staged,
    asked,
    copy: () => copy!,
    of: (command: string) => asked.filter((a) => a.command === `mobile_${command}`),
  }
}

const KEYS = { docKey: 'k', sessionId: 's' }
const LARGE = bytesOf(FILE_WHOLE_BYTES + FILE_PIECE_BYTES)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a new recovery copy', () => {
  it('takes a small document along at once', async () => {
    const document = bytesOf(FILE_WHOLE_BYTES)
    const side = nativeSide(document)
    const { copyId } = await beginRecoveryEdits(side.client, { ...KEYS, document })
    expect(copyId).toBe(side.copy().id)
    expect(equal(side.copy().document, document)).toBe(true)
    expect(side.asked.map((a) => a.command)).toEqual(['mobile_recovery_begin'])
    expect(side.asked[0].args.docKey).toBe('k')
  })

  it('lets the native side copy a large one from its own file', async () => {
    const side = nativeSide(LARGE)
    await beginRecoveryEdits(side.client, { ...KEYS, document: LARGE })
    expect(side.of('parts_copy_document')[0].args).toEqual({ sessionId: 's' })
    expect(side.of('parts_append')).toEqual([])
    expect(equal(side.copy().document, LARGE)).toBe(true)
    expect(side.staged.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('sends the document when the file is not what the page has', async () => {
    const refusing = nativeSide(LARGE, ({ command }) => {
      if (command === 'mobile_parts_copy_document') throw refused('mobile.parts.documentChanged')
    })
    // what the page has came to it without a save: pages put in from another file
    const shorter = nativeSide(LARGE.subarray(1))
    for (const side of [refusing, shorter]) {
      await beginRecoveryEdits(side.client, { ...KEYS, document: LARGE })
      expect(side.of('parts_append').length).toBeGreaterThan(1)
      expect(equal(side.copy().document, LARGE)).toBe(true)
      expect(side.staged.size).toBe(0)
    }
  })

  it('does not wait for a file that has to be downloaded, and deletes what comes late', async () => {
    let arrive = () => {}
    const side = nativeSide(LARGE, ({ command }) =>
      command === 'mobile_parts_copy_document'
        ? new Promise<void>((resolve) => (arrive = resolve))
        : undefined,
    )
    const begun = beginRecoveryEdits(side.client, { ...KEYS, document: LARGE })
    await vi.advanceTimersByTimeAsync(DOCUMENT_COPY_WAIT_MS - 1)
    expect(side.of('parts_begin')).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await begun
    expect(equal(side.copy().document, LARGE)).toBe(true)
    expect(side.staged.size).toBe(0)
    arrive()
    await vi.advanceTimersByTimeAsync(0)
    expect(side.staged.size).toBe(0)
    expect(side.of('recovery_begin')).toHaveLength(1)
  })

  it('is given up as soon as it is not wanted, with nothing left of it', async () => {
    // before it, while the native side copies, and between two pieces
    for (const [answers, calls] of [
      [0, 0],
      [1, 1],
    ] as const) {
      const side = nativeSide(LARGE)
      let asked = 0
      await expect(
        beginRecoveryEdits(side.client, {
          ...KEYS,
          document: LARGE,
          wanted: () => asked++ < answers,
        }),
      ).rejects.toBeInstanceOf(FileContentDropped)
      expect(side.of('parts_copy_document')).toHaveLength(calls)
      expect(side.of('recovery_begin')).toEqual([])
      expect(side.staged.size).toBe(0)
    }
    const side = nativeSide(LARGE, ({ command }) => {
      if (command === 'mobile_parts_copy_document') throw refused('mobile.parts.documentChanged')
    })
    await expect(
      beginRecoveryEdits(side.client, {
        ...KEYS,
        document: LARGE,
        wanted: () => side.of('parts_append').length < 2,
      }),
    ).rejects.toBeInstanceOf(FileContentDropped)
    expect(side.of('recovery_begin')).toEqual([])
    expect(side.staged.size).toBe(0)
  })

  it('leaves no file staged when it cannot be begun, and says why', async () => {
    const side = nativeSide(LARGE, ({ command }) => {
      if (command === 'mobile_recovery_begin') throw refused('mobile.recovery.writeFailed')
    })
    await expect(
      beginRecoveryEdits(side.client, { ...KEYS, document: LARGE }),
    ).rejects.toMatchObject({ messageKey: 'mobile.recovery.writeFailed' })
    expect(side.staged.size).toBe(0)
  })
})

describe('a document that takes the native side long to copy', () => {
  const PIECE_MS = 100
  const PIECES = Math.ceil(LARGE.length / FILE_PIECE_BYTES)
  /** While the third piece is on its way. */
  const AMID = DOCUMENT_COPY_WAIT_MS + PIECE_MS * 2.5
  const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  /** The copy comes `copyMs` after it was asked for; each piece takes `PIECE_MS`. */
  const slowSide = (copyMs: number, on?: Parameters<typeof nativeSide>[1], file = LARGE) =>
    nativeSide(file, async (call, nth) => {
      if (call.command === 'mobile_parts_copy_document') await after(copyMs)
      if (call.command === 'mobile_parts_append') await after(PIECE_MS)
      await on?.(call, nth)
    })
  /** Until all is quiet: how it ended. */
  const outcome = async (side: ReturnType<typeof nativeSide>, wanted?: () => boolean) => {
    const begun = beginRecoveryEdits(side.client, { ...KEYS, document: LARGE, wanted }).then(
      ({ copyId }) => copyId,
      (err: unknown) => err,
    )
    await vi.advanceTimersByTimeAsync(DOCUMENT_COPY_WAIT_MS * 3)
    expect(side.staged.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    return begun
  }
  const begunWithPieces = (side: ReturnType<typeof nativeSide>) => {
    const [{ args }] = side.of('recovery_begin')
    return (args.parts as { id: string }).id === side.of('parts_append')[0].args.id
  }

  it('is taken from the copy that comes while the pieces go, and no more of them are sent', async () => {
    const side = slowSide(AMID)
    expect(await outcome(side)).toBe(side.copy().id)
    expect(side.of('parts_append')).toHaveLength(3)
    expect(side.of('recovery_begin')).toHaveLength(1)
    expect(begunWithPieces(side)).toBe(false)
    expect(equal(side.copy().document, LARGE)).toBe(true)
  })

  it('goes in pieces to the end when the copy fails late or is of another length', async () => {
    const failing = slowSide(AMID, ({ command }) => {
      if (command === 'mobile_parts_copy_document') throw refused('mobile.parts.documentChanged')
    })
    for (const side of [failing, slowSide(AMID, undefined, LARGE.subarray(1))]) {
      expect(await outcome(side)).toBe(side.copy().id)
      expect(side.of('parts_append')).toHaveLength(PIECES)
      expect(side.of('recovery_begin')).toHaveLength(1)
      expect(equal(side.copy().document, LARGE)).toBe(true)
    }
  })

  it('is begun once when the copy comes after the pieces, or while they are taken', async () => {
    const sent = DOCUMENT_COPY_WAIT_MS + PIECE_MS * PIECES
    for (const copyMs of [sent + 50, sent + 5000]) {
      const side = slowSide(copyMs, ({ command }) =>
        command === 'mobile_recovery_begin' ? after(100) : undefined,
      )
      expect(await outcome(side)).toBe(side.copy().id)
      expect(side.of('recovery_begin')).toHaveLength(1)
      expect(begunWithPieces(side)).toBe(true)
      expect(equal(side.copy().document, LARGE)).toBe(true)
    }
  })

  it('is given up between two pieces, whether the copy is there or comes later', async () => {
    for (const copyMs of [AMID, AMID + 5000]) {
      const side = slowSide(copyMs)
      // no is said once: what is wanted after that is another copy
      let said = 0
      const wanted = () => side.of('parts_append').length < 3 || said++ > 0
      expect(await outcome(side, wanted)).toBeInstanceOf(FileContentDropped)
      expect(side.of('parts_append')).toHaveLength(3)
      expect(side.of('recovery_begin')).toEqual([])
    }
  })

  it('leaves nothing staged when it cannot be begun with the late copy, and is not tried twice', async () => {
    const side = slowSide(AMID, ({ command }) => {
      if (command === 'mobile_recovery_begin') throw refused('mobile.recovery.writeFailed')
    })
    expect(await outcome(side)).toMatchObject({ messageKey: 'mobile.recovery.writeFailed' })
    expect(side.of('recovery_begin')).toHaveLength(1)
    expect(begunWithPieces(side)).toBe(false)
  })

  const thirdPieceFails: Parameters<typeof nativeSide>[1] = ({ command }, nth) => {
    if (command === 'mobile_parts_append' && nth === 3) throw refused('mobile.fs.ioError')
  }

  it('goes on with the copy that is there when a piece cannot be written', async () => {
    const side = slowSide(AMID, thirdPieceFails)
    expect(await outcome(side)).toBe(side.copy().id)
    expect(side.of('parts_append')).toHaveLength(3)
    expect(side.of('recovery_begin')).toHaveLength(1)
    expect(begunWithPieces(side)).toBe(false)
    expect(equal(side.copy().document, LARGE)).toBe(true)
  })

  it('does not go on after such a piece when it is not wanted any more', async () => {
    const side = slowSide(AMID, thirdPieceFails)
    const wanted = () => side.of('parts_append').length < 3
    expect(await outcome(side, wanted)).toBeInstanceOf(FileContentDropped)
    expect(side.of('recovery_begin')).toEqual([])
  })

  it('tells of such a piece when there is no copy yet', async () => {
    const side = slowSide(AMID + 5000, thirdPieceFails)
    expect(await outcome(side)).toMatchObject({ messageKey: 'mobile.fs.ioError' })
    expect(side.of('recovery_begin')).toEqual([])
  })

  it('is not begun again with the copy when it could not be begun with the pieces', async () => {
    const side = slowSide(DOCUMENT_COPY_WAIT_MS + PIECE_MS * PIECES + 50, async ({ command }) => {
      if (command !== 'mobile_recovery_begin') return
      await after(100)
      throw refused('mobile.recovery.writeFailed')
    })
    expect(await outcome(side)).toMatchObject({ messageKey: 'mobile.recovery.writeFailed' })
    expect(side.of('recovery_begin')).toHaveLength(1)
    expect(begunWithPieces(side)).toBe(true)
  })
})

describe('the log of a recovery copy', () => {
  const begun = async (on?: Parameters<typeof nativeSide>[1]) => {
    const side = nativeSide(new Uint8Array(4), on)
    const document = new Uint8Array(4)
    const { copyId } = await beginRecoveryEdits(side.client, { ...KEYS, document })
    return { side, input: { docKey: 'k', copyId, title: 'a.pdf' } }
  }

  it('is whole with the last piece alone', async () => {
    const { side, input } = await begun()
    const first = bytesOf(FILE_PIECE_BYTES * 2 + 5)
    expect(await appendRecoveryEdits(side.client, { ...input, offset: 0, bytes: first })).toBe(
      first.length,
    )
    const sent = side.of('recovery_append')
    expect(sent.map((a) => a.args.offset)).toEqual([0, FILE_PIECE_BYTES, FILE_PIECE_BYTES * 2])
    expect(sent.map((a) => a.args.state)).toEqual([
      undefined,
      undefined,
      { format: 'pdf', title: 'a.pdf' },
    ])
    const more = bytesOf(10)
    const length = await appendRecoveryEdits(side.client, {
      ...input,
      offset: first.length,
      bytes: more,
    })
    expect(length).toBe(first.length + 10)
    expect(side.copy().states).toBe(2)
    expect(equal(side.copy().log, Buffer.concat([first, more]))).toBe(true)
  })

  it('does not need another piece where the last one ends even', async () => {
    const { side, input } = await begun()
    await appendRecoveryEdits(side.client, {
      ...input,
      offset: 0,
      bytes: bytesOf(FILE_PIECE_BYTES),
    })
    expect(side.of('recovery_append')).toHaveLength(1)
    expect(side.copy().states).toBe(1)
  })

  it('goes in larger pieces while the app is behind others', async () => {
    const page = { visibilityState: 'visible' }
    vi.stubGlobal('document', page)
    const { side, input } = await begun(({ command }) => {
      if (command === 'mobile_recovery_append') page.visibilityState = 'hidden'
    })
    const bytes = bytesOf(FILE_PIECE_BYTES + FILE_HIDDEN_PIECE_BYTES + 1)
    await appendRecoveryEdits(side.client, { ...input, offset: 0, bytes })
    expect(side.of('recovery_append').map((a) => a.args.offset)).toEqual([
      0,
      FILE_PIECE_BYTES,
      FILE_PIECE_BYTES + FILE_HIDDEN_PIECE_BYTES,
    ])
    expect(equal(side.copy().log, bytes)).toBe(true)
  })

  it('ends when it is not wanted, and is written over from the same place', async () => {
    const { side, input } = await begun()
    await appendRecoveryEdits(side.client, { ...input, offset: 0, bytes: bytesOf(100) })
    const lost = bytesOf(FILE_PIECE_BYTES * 3)
    const before = side.of('recovery_append').length
    await expect(
      appendRecoveryEdits(side.client, {
        ...input,
        offset: 100,
        bytes: lost,
        wanted: () => side.of('recovery_append').length < before + 2,
      }),
    ).rejects.toBeInstanceOf(FileContentDropped)
    expect(side.copy().states).toBe(1)
    const again = bytesOf(7)
    const input2 = { ...input, offset: 100, bytes: again }
    expect(await appendRecoveryEdits(side.client, input2)).toBe(107)
    expect(equal(side.copy().log, Buffer.concat([bytesOf(100), again]))).toBe(true)
  })

  it('tells a copy that is gone from another failure', async () => {
    const { side, input } = await begun()
    const append = (copyId: string, offset: number) =>
      appendRecoveryEdits(side.client, { ...input, copyId, offset, bytes: bytesOf(1) })
    const gone = await append('other', 0).catch((err: unknown) => err)
    const gap = await append(input.copyId, 9).catch((err: unknown) => err)
    expect(isUnknownRecoveryCopy(gone)).toBe(true)
    expect(isUnknownRecoveryCopy(gap)).toBe(false)
    expect(isUnknownRecoveryCopy(new FileContentDropped())).toBe(false)
    expect(isUnknownRecoveryCopy(undefined)).toBe(false)
  })

  it('is read back as raw bytes, with its document', async () => {
    const { side, input } = await begun()
    await appendRecoveryEdits(side.client, { ...input, offset: 0, bytes: bytesOf(50) })
    const log = await readRecoveryEdits(side.client, 'k')
    expect(log).toBeInstanceOf(Uint8Array)
    expect(equal(log, bytesOf(50))).toBe(true)
    expect(equal(await readRecoveryDocument(side.client, 'k'), new Uint8Array(4))).toBe(true)
    expect(side.asked.at(-1)!.args).toEqual({ docKey: 'k' })
  })
})
