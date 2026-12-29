// A large PDF on its way to the native side: a save, a save under another name, a shared copy, a
// redacted copy and a recovery copy go in pieces and never as one text, a file that is refused is
// not sent twice, and a recovery copy gives way to a save. The native side is one in memory.
import { PDFDocument } from 'pdf-lib'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FILE_WHOLE_BYTES } from '@genoffice/mobile-bridge/file-content'
import {
  createMobileClient,
  type MobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { createPdfEditorKind } from '../src/renderer/editors/pdf/kind'
import { orderRecovery } from '../src/renderer/recoveryOrder'
import { bigPdf, docState, openStudy, setUpStudy, tearDownStudy, textPdf } from './helpers/pdfStudy'

vi.setConfig({ testTimeout: 60_000 })
beforeEach(setUpStudy)
afterEach(tearDownStudy)

interface Asked {
  readonly command: string
  readonly args: Record<string, unknown>
}
/** Staged files, what every command was given, and the bytes of what was written. */
function nativeSide() {
  const staged = new Map<string, Uint8Array>()
  const asked: Asked[] = []
  const written: { command: string; bytes: Uint8Array }[] = []
  const answers = new Map<string, () => unknown>()
  let onAppend = (_nth: number) => {}
  let next = 0
  const session: MobileDocSession = {
    sessionId: 's2',
    docKey: 'k2',
    name: 'copy.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      const name = command.replace('mobile_', '')
      asked.push({ command: name, args })
      await Promise.resolve()
      if (name === 'parts_begin') {
        staged.set(`f${++next}`, new Uint8Array())
        return { id: `f${next}` } as T
      }
      const id = String(args.id)
      if (name === 'parts_append') {
        const piece = Buffer.from(String(args.chunkBase64), 'base64')
        staged.set(id, new Uint8Array(Buffer.concat([staged.get(id)!, piece])))
        onAppend(count('parts_append'))
        return {} as T
      }
      if (name === 'parts_discard') {
        staged.delete(id)
        return {} as T
      }
      if (name === 'parts_copy_document') throw new Error('not from its file')
      const answer = answers.get(name)
      if (answer) {
        const said = answer()
        if (said instanceof Error || (said as { code?: string })?.code) throw said
      }
      const parts = args.parts as { id: string; bytes: number } | undefined
      if (parts) {
        expect(staged.get(parts.id)!.length).toBe(parts.bytes)
        written.push({ command: name, bytes: staged.get(parts.id)! })
      }
      if (name === 'recovery_begin') return { copyId: 'c' } as T
      return (name === 'save_as_file_bytes' ? session : { ok: true }) as T
    },
    listen: async () => () => {},
  }
  const count = (command: string) => asked.filter((a) => a.command === command).length
  return {
    client: createMobileClient(transport),
    staged,
    asked,
    written,
    count,
    answer: (command: string, say: () => unknown) => answers.set(command, say),
    atPiece: (tell: (nth: number) => void) => (onAppend = tell),
    noTextOfAFile: () => {
      for (const { command, args } of asked) {
        expect(args.bytesBase64 ?? null, command).toBeNull()
        const piece = args.chunkBase64
        if (piece) expect(String(piece).length).toBeLessThanOrEqual((FILE_WHOLE_BYTES / 3) * 4)
      }
    },
  }
}

const stroke = (y: number) => ({
  op: 'addDrawing' as const,
  drawing: {
    kind: 'ink' as const,
    tool: 'ballpoint' as const,
    pageIndex: 0,
    color: [0, 0, 1] as [number, number, number],
    width: 2,
    paths: [[40, y, 90, y + 10, 140, y]],
  },
})

async function openBig(
  native: ReturnType<typeof nativeSide>,
  client: MobileClient = native.client,
) {
  const study = await openStudy(await bigPdf())
  ;(study.host as { client: MobileClient }).client = client
  study.edit.services.dispatch([stroke(400)])
  return study
}
const pageOf = async (bytes: Uint8Array) => {
  const page = (await PDFDocument.load(bytes)).getPage(0)
  return page.node.Annots()?.size() ?? 0
}

describe('a large PDF', () => {
  it('is saved in pieces, with what was written in it', async () => {
    const native = nativeSide()
    const { doc } = await openBig(native)
    await act(async () => expect(await doc.save!(docState(), false)).toBe(true))
    expect(native.written.map((w) => w.command)).toEqual(['save_file_bytes'])
    expect(await pageOf(native.written[0]!.bytes)).toBe(1)
    expect(native.staged.size).toBe(0)
    native.noTextOfAFile()
  })

  it('goes to a new file when its own cannot be written, without being sent again', async () => {
    const native = nativeSide()
    native.answer('save_file_bytes', () => ({
      code: 'READ_ONLY_URI',
      messageKey: 'mobile.save.readOnly',
    }))
    const { doc } = await openBig(native)
    await act(async () => expect(await doc.save!(docState(), false)).toBe(true))
    expect(native.written.map((w) => w.command)).toEqual(['save_as_file_bytes'])
    expect(native.count('parts_begin')).toBe(1)
    const given = native.asked.filter((a) => a.args.parts).map((a) => a.args.parts)
    expect(given).toHaveLength(2)
    expect(given[0]).toEqual(given[1])
    expect(native.staged.size).toBe(0)
    native.noTextOfAFile()
  })

  it('stays as it was, with its edits, when a piece does not arrive', async () => {
    const native = nativeSide()
    const { doc, edit, toasts } = await openBig(native)
    native.atPiece((nth) => {
      if (nth === 2) throw Object.assign(new Error('no room'), { code: 'INTERNAL_ERROR' })
    })
    await act(async () => expect(await doc.save!(docState(), false)).toBe(false))
    expect(native.written).toEqual([])
    expect(native.count('save_file_bytes')).toBe(0)
    expect(native.staged.size).toBe(0)
    expect(edit.store.hasEdits()).toBe(true)
    expect(toasts.at(-1)!.tone).toBe('error')
  })

  it('is shared with its edits, and redacted into a copy, in pieces', async () => {
    const native = nativeSide()
    const { doc, edit } = await openBig(native)
    await act(async () => doc.share!(docState()))
    expect(native.written.map((w) => w.command)).toEqual(['share_file'])
    await act(async () => expect(await doc.save!(docState(), false)).toBe(true))
    await act(async () => {
      const done = await edit.services.applyRedactions([
        { pageIndex: 0, rect: [30, 390, 200, 420] },
      ])
      expect(done).toMatchObject({ ok: true, savedAsNew: true })
    })
    const copy = native.asked.find((a) => a.command === 'save_as_file_bytes')!
    expect(copy.args.forbidSameTarget).toBe(true)
    expect(native.staged.size).toBe(0)
    native.noTextOfAFile()
  })
})

describe('the recovery copy of a large PDF', () => {
  it('goes in pieces, and once', async () => {
    const native = nativeSide()
    const { doc, edit } = await openBig(native)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => doc.writeRecovery!(docState()))
    // the native side has no file to copy from here: it is sent the document, once
    expect(native.written.map((w) => w.command)).toEqual(['recovery_begin'])
    expect(native.written[0]!.bytes).toEqual(edit.getModel().originalBytes)
    edit.services.dispatch([stroke(300)])
    await act(async () => doc.writeRecovery!(docState()))
    expect(native.count('recovery_begin')).toBe(1)
    expect(native.count('recovery_append')).toBe(2)
    expect(native.staged.size).toBe(0)
    native.noTextOfAFile()
  })

  it('gives way to a save that begins while it is on its way', async () => {
    const native = nativeSide()
    const ordered = orderRecovery(native.client)
    const { doc } = await openBig(native, ordered.client)
    ordered.know({ sessionId: 's1', docKey: 'k1' })
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    let saved: Promise<boolean> | null = null
    native.atPiece(() => {
      saved ??= doc.save!(docState(), false)
    })
    await act(async () => {
      await ordered.copy(doc, 'k1', () => doc.writeRecovery!(docState()))
      expect(await saved).toBe(true)
    })
    // only the save wrote; the copy was dropped after its first piece, and none comes after the save
    expect(native.count('recovery_begin')).toBe(0)
    expect(native.count('recovery_append')).toBe(0)
    expect(native.written.map((w) => w.command)).toEqual(['save_file_bytes'])
    expect(native.staged.size).toBe(0)
  })
})

describe('a PDF that is opened', () => {
  it('comes as raw bytes where the native side has them, and as text where it has not', async () => {
    const bytes = await textPdf(['Hello'])
    const session = { ...docState().session }
    const base = {
      getAppPrefs: async () => ({ lang: 'ko' }),
      readFileBytes: vi.fn(async () => ({ bytesBase64: Buffer.from(bytes).toString('base64') })),
    }
    const readPdfBytes = vi.fn(async () => bytes)
    for (const [client, raw] of [
      [{ ...base, readPdfBytes }, true],
      [base, false],
    ] as const) {
      readPdfBytes.mockClear()
      base.readFileBytes.mockClear()
      const opened = await createPdfEditorKind().open({
        session,
        client: client as unknown as MobileClient,
        isUntitled: false,
      } as Parameters<ReturnType<typeof createPdfEditorKind>['open']>[0])
      expect(readPdfBytes).toHaveBeenCalledTimes(raw ? 1 : 0)
      expect(base.readFileBytes).toHaveBeenCalledTimes(raw ? 0 : 1)
      opened.discard?.()
    }
  })
})
