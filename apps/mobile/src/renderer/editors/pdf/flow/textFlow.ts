/**
 * The screen's side of the text flow: asks the engine worker for one page at a
 * time, the page being looked at first, and fetches its neighbours ahead when
 * nobody waits. One question is out at any moment, so a save or the next page
 * waits for one page of reading at most.
 *
 * The worker stops when it has been idle for a while and forgets the document;
 * the next page opens it again.
 */
import type { PdfEngine } from '../engine'
import { documentReadPassword } from '../edit/readPassword'
import type { PdfOpenedDocument } from '../view/model'
import { FLOW_CLOSED } from './engine/errors'
import type { FlowPage } from './types'

export type FlowEngine = Pick<PdfEngine, 'flowOpen' | 'flowPage' | 'flowClose'>
export type FlowSource = Pick<
  PdfOpenedDocument,
  'originalBytes' | 'password' | 'encrypted' | 'damaged' | 'pages'
>

export interface TextFlow {
  /**
   * The text of page `index`, 0-based in the order of the stored file (changes not saved yet are
   * not in it). A page that is not in the file (a note page just added) is 'empty'. Rejects when
   * the document cannot be read, and with TextFlowStoppedError after `dispose()`.
   */
  page(index: number): Promise<FlowPage>
  /** The page if it is already here */
  peek(index: number): FlowPage | null
  /** Closes the document in the worker; pages still waited for reject */
  dispose(): void
}

export class TextFlowStoppedError extends Error {
  constructor() {
    super('text flow stopped')
    this.name = 'TextFlowStoppedError'
  }
}

/** neighbours fetched ahead, in this order: reading goes on more often than back */
const AHEAD = [1, -1, 2]
/** quiet time after a page before fetching ahead, so the screen draws first */
const AHEAD_DELAY_MS = 150
/** pages kept on this side */
const KEPT_PAGES = 24

/** one number per opened document for the life of the page (see FlowClosedError) */
let lastId = 0

interface Waiting {
  promise: Promise<FlowPage>
  resolve(page: FlowPage): void
  reject(error: unknown): void
}

export function createTextFlow(engine: FlowEngine, model: FlowSource): TextFlow {
  const id = ++lastId
  const pages = new Map<number, FlowPage>()
  const waiting = new Map<number, Waiting>()
  /** pages asked for, the latest last: it is the one on the screen */
  let asked: number[] = []
  /** pages that could not be read: not fetched ahead again, only when asked for */
  const failed = new Set<number>()
  let around: number | null = null
  let opening: Promise<unknown> | null = null
  let busy = false
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const open = (): Promise<unknown> => {
    opening ??= (async () => {
      let bytes = model.originalBytes
      if (model.damaged) {
        // the pages the screen counts are those of the patched copy it shows
        const { patchMissingPageKids } =
          await import('../../../../../../pdf/src/renderer/page-tree-patch')
        bytes = (await patchMissingPageKids(bytes))?.bytes ?? bytes
        // closed meanwhile: nothing would close what is opened now
        if (disposed) throw new TextFlowStoppedError()
      }
      await engine.flowOpen(id, bytes, documentReadPassword(model))
    })().catch((error: unknown) => {
      opening = null
      throw error
    })
    return opening
  }

  const read = async (index: number): Promise<FlowPage> => {
    await open()
    try {
      return await engine.flowPage(id, index)
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== FLOW_CLOSED || disposed) throw error
      opening = null
      await open()
      return engine.flowPage(id, index)
    }
  }

  const keep = (page: FlowPage) => {
    pages.delete(page.pageIndex)
    pages.set(page.pageIndex, page)
    if (pages.size > KEPT_PAGES) pages.delete(pages.keys().next().value!)
  }

  const known = (index: number) => {
    const page = pages.get(index)
    if (page) keep(page)
    return page
  }

  const nextAhead = (): number | undefined => {
    if (around === null) return undefined
    const from = around
    return AHEAD.map((by) => from + by).find(
      (i) => i >= 0 && i < model.pages.length && !pages.has(i) && !failed.has(i),
    )
  }

  const run = (index: number) => {
    busy = true
    read(index).then(
      (page) =>
        done(index, () => {
          if (disposed) return
          failed.delete(index)
          keep(page)
          waiting.get(index)?.resolve(page)
        }),
      (error: unknown) =>
        done(index, () => {
          failed.add(index)
          waiting.get(index)?.reject(error)
        }),
    )
  }

  const done = (index: number, settle: () => void) => {
    busy = false
    settle()
    waiting.delete(index)
    asked = asked.filter((i) => i !== index)
    pump()
  }

  const pump = () => {
    if (busy || disposed) return
    const wanted = asked[asked.length - 1]
    if (wanted !== undefined) {
      run(wanted)
      return
    }
    if (timer !== null || nextAhead() === undefined) return
    timer = setTimeout(() => {
      timer = null
      const ahead = nextAhead()
      if (!busy && !disposed && asked.length === 0 && ahead !== undefined) run(ahead)
    }, AHEAD_DELAY_MS)
  }

  return {
    page(index) {
      if (disposed) return Promise.reject(new TextFlowStoppedError())
      if (!Number.isInteger(index) || index < 0 || index >= model.pages.length) {
        return Promise.resolve({ pageIndex: index, status: 'empty', blocks: [] })
      }
      around = index
      const here = known(index)
      if (here) {
        pump()
        return Promise.resolve(here)
      }
      let wait = waiting.get(index)
      if (!wait) {
        let resolve!: Waiting['resolve']
        let reject!: Waiting['reject']
        const promise = new Promise<FlowPage>((yes, no) => {
          resolve = yes
          reject = no
        })
        wait = { promise, resolve, reject }
        waiting.set(index, wait)
      }
      asked = [...asked.filter((i) => i !== index), index]
      pump()
      return wait.promise
    },

    peek: (index) => known(index) ?? null,

    dispose() {
      if (disposed) return
      disposed = true
      if (timer !== null) clearTimeout(timer)
      for (const wait of waiting.values()) wait.reject(new TextFlowStoppedError())
      waiting.clear()
      asked = []
      pages.clear()
      if (opening) void engine.flowClose(id).catch(() => {})
    },
  }
}
