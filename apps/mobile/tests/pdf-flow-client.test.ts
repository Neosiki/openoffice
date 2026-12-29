// @vitest-environment node
/**
 * The screen's side of the text flow (flow/textFlow): one question to the
 * engine at a time, the page on the screen before its neighbours, a stopped
 * worker opened again; and the same over the engine's own messages with real
 * PDFium, encrypted files included.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { patchMissingPageKids } from '../../pdf/src/renderer/page-tree-patch'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import {
  createPdfEngineClient,
  type EngineWorkerLike,
} from '../src/renderer/editors/pdf/engine/client'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  createTextFlow,
  TextFlowStoppedError,
  type FlowEngine,
  type FlowPage,
  type FlowSource,
} from '../src/renderer/editors/pdf/flow'

const source = (pages: number, over: Partial<FlowSource> = {}): FlowSource => ({
  originalBytes: new Uint8Array([1, 2, 3]),
  password: null,
  encrypted: false,
  damaged: false,
  pages: Array.from({ length: pages }, () => ({})) as unknown as FlowSource['pages'],
  ...over,
})

const pageOf = (pageIndex: number): FlowPage => ({ pageIndex, status: 'text', blocks: [] })

/** An engine that answers a page only when told to */
function slowEngine() {
  const calls: string[] = []
  const waiting: { index: number; answer(): void; fail(error: unknown): void }[] = []
  const engine: FlowEngine = {
    flowOpen: vi.fn(async (id: number) => {
      calls.push(`open ${id}`)
      return { pageCount: 0 }
    }),
    flowPage: vi.fn((_id: number, index: number) => {
      calls.push(`page ${index}`)
      return new Promise<FlowPage>((yes, no) => {
        waiting.push({ index, answer: () => yes(pageOf(index)), fail: no })
      })
    }),
    flowClose: vi.fn(async (id: number) => {
      calls.push(`close ${id}`)
    }),
  }
  const settle = () => vi.advanceTimersByTimeAsync(0)
  return {
    engine,
    /** page calls so far */
    pages: () => calls.filter((c) => c.startsWith('page')).map((c) => Number(c.slice(5))),
    opened: () => calls.filter((c) => c.startsWith('open')).length,
    /** how many pages the engine is reading right now */
    busy: () => waiting.length,
    async answer() {
      waiting.shift()!.answer()
      await settle()
    },
    async fail(error: unknown) {
      waiting.shift()!.fail(error)
      await settle()
    },
    settle,
  }
}

const QUIET_MS = 1000

describe('createTextFlow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens the document once and asks for one page at a time, the latest first', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(40))
    const got: number[] = []
    for (const i of [5, 20, 30]) void flow.page(i).then((p) => got.push(p.pageIndex))
    await e.settle()
    expect(e.pages()).toEqual([5])
    await e.answer()
    expect(e.busy()).toBe(1)
    await e.answer()
    await e.answer()
    // the page scrolled to last does not wait for the one passed on the way
    expect(e.pages().slice(0, 3)).toEqual([5, 30, 20])
    expect(got).toEqual([5, 30, 20])
    expect(e.opened()).toBe(1)
    flow.dispose()
  })

  it('asks once for a page two callers wait for, and keeps it', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(1))
    const both = Promise.all([flow.page(0), flow.page(0)])
    expect(flow.peek(0)).toBeNull()
    await e.settle()
    await e.answer()
    const [a, b] = await both
    expect(a).toBe(b)
    expect(await flow.page(0)).toBe(a)
    expect(flow.peek(0)).toBe(a)
    expect(e.pages()).toEqual([0])
    flow.dispose()
  })

  it('fetches the pages around when nobody waits: next, the one before, then the one after next', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(40))
    void flow.page(10)
    await e.settle()
    await e.answer()
    // not at once: the screen draws first
    expect(e.pages()).toEqual([10])
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(QUIET_MS)
      expect(e.busy()).toBe(1)
      await e.answer()
    }
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(e.pages()).toEqual([10, 11, 9, 12])
    expect(flow.peek(11)).toEqual(pageOf(11))
    flow.dispose()
  })

  it('does not fetch past either end of the document', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(2))
    void flow.page(0)
    await e.settle()
    await e.answer()
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    await e.answer()
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(e.pages()).toEqual([0, 1])
    flow.dispose()
  })

  it('puts a page asked for before those still to be fetched ahead', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(40))
    void flow.page(10)
    await e.settle()
    await e.answer()
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(e.pages()).toEqual([10, 11])
    void flow.page(30)
    await e.settle()
    // one page of reading ahead is all it waits for
    await e.answer()
    expect(e.pages()).toEqual([10, 11, 30])
    await e.answer()
    flow.dispose()
  })

  it('answers empty for a page that is not in the file, without asking', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(3))
    expect(await flow.page(3)).toEqual({ pageIndex: 3, status: 'empty', blocks: [] })
    expect((await flow.page(-1)).status).toBe('empty')
    expect(e.engine.flowOpen).not.toHaveBeenCalled()
    flow.dispose()
  })

  it('opens the document again when the worker was stopped in between', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(1))
    const page = flow.page(0)
    await e.settle()
    await e.fail(Object.assign(new Error('not open'), { code: 'EFLOWCLOSED' }))
    expect(e.opened()).toBe(2)
    await e.answer()
    expect(await page).toEqual(pageOf(0))
    flow.dispose()
  })

  it('passes a failure on, and tries again when asked again', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(2))
    const page = flow.page(0)
    const failed = expect(page).rejects.toThrow('no memory')
    await e.settle()
    await e.fail(new Error('no memory'))
    await failed
    const again = flow.page(0)
    await e.settle()
    await e.answer()
    expect(await again).toEqual(pageOf(0))
    flow.dispose()
  })

  it('does not keep fetching a neighbour that cannot be read', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(2))
    void flow.page(0)
    await e.settle()
    await e.answer()
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    await e.fail(new Error('no memory'))
    await vi.advanceTimersByTimeAsync(10 * QUIET_MS)
    expect(e.pages()).toEqual([0, 1])
    flow.dispose()
  })

  it('tells a password that does not open the file, and opens again when asked again', async () => {
    const e = slowEngine()
    vi.mocked(e.engine.flowOpen).mockRejectedValueOnce(
      Object.assign(new Error('locked'), { code: 'password-required' }),
    )
    const flow = createTextFlow(e.engine, source(1))
    await expect(flow.page(0)).rejects.toMatchObject({ code: 'password-required' })
    void flow.page(0)
    await e.settle()
    await e.answer()
    expect(flow.peek(0)).toEqual(pageOf(0))
    flow.dispose()
  })

  it('gives the engine the password the editor holds, empty for a file locked by its owner', async () => {
    const given = async (over: Partial<FlowSource>) => {
      const e = slowEngine()
      const flow = createTextFlow(e.engine, source(1, over))
      void flow.page(0).catch(() => {})
      await e.settle()
      flow.dispose()
      return vi.mocked(e.engine.flowOpen).mock.calls[0]!.slice(1)
    }
    const bytes = new Uint8Array([1, 2, 3])
    expect(await given({})).toEqual([bytes, undefined])
    expect(await given({ encrypted: true, password: 'open' })).toEqual([bytes, 'open'])
    expect(await given({ encrypted: true })).toEqual([bytes, ''])
  })

  it('lets everything go when disposed', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(40))
    const running = flow.page(5)
    const waiting = flow.page(6)
    const stopped = Promise.all(
      [running, waiting].map((p) => expect(p).rejects.toBeInstanceOf(TextFlowStoppedError)),
    )
    await e.settle()
    flow.dispose()
    flow.dispose()
    await stopped
    expect(e.engine.flowClose).toHaveBeenCalledTimes(1)
    await e.answer()
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    // neither the page still waited for nor a neighbour is read any more
    expect(e.pages()).toEqual([5])
    expect(flow.peek(5)).toBeNull()
    await expect(flow.page(5)).rejects.toBeInstanceOf(TextFlowStoppedError)
  })

  it('has nothing to close when no page was ever asked for', () => {
    const e = slowEngine()
    createTextFlow(e.engine, source(3)).dispose()
    expect(e.engine.flowClose).not.toHaveBeenCalled()
  })

  it('keeps the last pages only', async () => {
    const e = slowEngine()
    const flow = createTextFlow(e.engine, source(60))
    for (let i = 0; i < 60; i += 2) {
      void flow.page(i)
      await e.settle()
      await e.answer()
    }
    expect(flow.peek(58)).not.toBeNull()
    expect(flow.peek(0)).toBeNull()
    flow.dispose()
  })
})

describe('over the engine', () => {
  const load = createRequire(import.meta.url)
  const wasm = () =>
    setEngineAssetLoader(async (asset) => {
      expect(asset).toBe('pdfium.wasm')
      return new Uint8Array(readFileSync(load.resolve('@embedpdf/pdfium/pdfium.wasm')))
    })
  afterEach(() => setEngineAssetLoader(null))

  const FIXTURES = resolve(__dirname, '../../pdf/tests/fixtures')

  it('reads an encrypted file with its password, and says when it is wrong', async () => {
    wasm()
    const engine = createInThreadPdfEngine()
    const originalBytes = new Uint8Array(readFileSync(resolve(FIXTURES, 'enc256.pdf')))
    const flow = createTextFlow(
      engine,
      source(1, { originalBytes, encrypted: true, password: 'user123' }),
    )
    const page = await flow.page(0)
    expect(page.status).toBe('text')
    expect(page.blocks.length).toBeGreaterThan(0)
    flow.dispose()

    const wrong = createTextFlow(engine, source(1, { originalBytes, encrypted: true }))
    await expect(wrong.page(0)).rejects.toMatchObject({ code: 'password-required' })
    wrong.dispose()
  }, 60_000)

  it('keeps two documents apart and forgets a closed one', async () => {
    wasm()
    const engine = createInThreadPdfEngine()
    const doc = async (text: string) => {
      const pdf = await PDFDocument.create()
      pdf.addPage([400, 300]).drawText(text, { x: 40, y: 200, size: 12 })
      return createTextFlow(engine, source(1, { originalBytes: await pdf.save() }))
    }
    const [a, b] = await Promise.all([doc('First file.'), doc('Second file.')])
    const texts = (await Promise.all([a!.page(0), b!.page(0)])).map(
      (p) => (p.blocks[0] as { text: string }).text,
    )
    expect(texts).toEqual(['First file.', 'Second file.'])
    a!.dispose()
    b!.dispose()

    const empty = await PDFDocument.create()
    empty.addPage()
    await engine.flowOpen(9001, await empty.save())
    await engine.flowClose(9001)
    await expect(engine.flowPage(9001, 0)).rejects.toMatchObject({ code: 'EFLOWCLOSED' })
  }, 60_000)

  it('reads a damaged file by the copy the screen shows', async () => {
    const pdf = await PDFDocument.create()
    for (const text of ['One.', 'Two.', 'Three.']) {
      pdf.addPage([400, 300]).drawText(text, { x: 40, y: 200, size: 12 })
    }
    await pdf.flush()
    pdf.context.delete(pdf.getPage(1).ref)
    const originalBytes = await pdf.save({ useObjectStreams: false })
    const given: Uint8Array[] = []
    const engine: FlowEngine = {
      flowOpen: async (_id, bytes) => {
        given.push(bytes)
        return { pageCount: 3 }
      },
      flowPage: async (_id, index) => pageOf(index),
      flowClose: async () => {},
    }
    for (const damaged of [false, true]) {
      const flow = createTextFlow(engine, source(3, { originalBytes, damaged }))
      await flow.page(0)
      flow.dispose()
    }
    expect(given[0]).toBe(originalBytes)
    // the copy has a blank page where the lost one was
    expect(given[1]!.length).toBeGreaterThan(originalBytes.length)

    // closed while the copy is being made: it is not opened after all
    const closed = createTextFlow(engine, source(3, { originalBytes, damaged: true }))
    const page = closed.page(0)
    closed.dispose()
    await expect(page).rejects.toBeInstanceOf(TextFlowStoppedError)
    await patchMissingPageKids(originalBytes)
    await new Promise((done) => setTimeout(done, 50))
    expect(given).toHaveLength(2)
  }, 60_000)

  it('does not start a worker to close a document', async () => {
    const createWorker = vi.fn((): EngineWorkerLike => {
      throw new Error('started')
    })
    await createPdfEngineClient({ createWorker }).flowClose(1)
    expect(createWorker).not.toHaveBeenCalled()
  })
})
