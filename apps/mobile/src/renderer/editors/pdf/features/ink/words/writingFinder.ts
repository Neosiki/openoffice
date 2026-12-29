// Finds handwriting while the find bar is open: gathers the lines of all pages, has the ones that
// were not read yet read, from the page on screen outwards, and tells as they come. Nothing is done
// for a document without any ink, and nothing goes on once the bar is closed. No React.
import type { Lang } from '@genoffice/i18n'
import type { PageGeom } from '../../../../../../../../pdf/src/renderer/annotations'
import type { EditSnapshot } from '../../../../../../../../pdf/src/renderer/edit-state'
import { lookInPacked, mayNameMore, namesInk } from '../../../edit/studyParts'
import type { PdfOpenedDocument } from '../../../view'
import { pageInkStrokes, type SavedInkStore } from '../layer'
import { penLifted, type WritingModel } from './writingModel'
import { writingHits, type WritingHit } from './writingSearch'
import { writtenLines, type WrittenLine } from './writtenLines'

/** What a stretch of work may take before the screen has its turn. */
const STRETCH_MS = 8
/** Results are told this often at most: each time the whole list is gone through. */
const TELL_MS = 200
/** What is written while the bar is open is looked at once the hand rests this long. */
const REST_MS = 1_000

export interface FinderSource {
  readonly model: PdfOpenedDocument
  readonly edits: EditSnapshot
  /** The file's annotations, read once for all who need them */
  readonly saved: SavedInkStore
  readonly geomOf: (pageIndex: number) => PageGeom
  readonly nearPage: number
  readonly lang: Lang
}

/** Whether the file names ink annotations, as far as is known, or some were read from it. */
function hasInk({ model, edits, saved }: FinderSource): boolean {
  if (edits.drawings.some(({ input }) => input.kind === 'ink')) return true
  if (saved.get(0) !== undefined) {
    return model.pages.some((_, i) => saved.get(i)?.some(({ type }) => type === 'ink'))
  }
  return namesInk(model)
}

/** Ends when `isSo`, asked again with each change, or when it is not wanted any more. */
function until(
  subscribe: (listener: () => void) => () => void,
  isSo: () => boolean,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((done) => {
    const look = () => {
      if (!signal.aborted && !isSo()) return
      stop()
      signal.removeEventListener('abort', look)
      done()
    }
    const stop = subscribe(look)
    signal.addEventListener('abort', look)
    look()
  })
}

export class WritingFinder {
  private lines: readonly WrittenLine[] = []
  private isBusy = false
  private count = 0
  private toldAt = 0
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly source: () => FinderSource,
    private readonly onEdits: (listener: () => void) => () => void,
    private readonly model: WritingModel,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    const stop = this.model.subscribe(listener)
    return () => {
      stop()
      this.listeners.delete(listener)
    }
  }
  /** Grows with what `hits` may answer. */
  readonly version = (): number => this.count
  /** Lines are still to be read: there may be more hits. */
  readonly busy = (): boolean => this.isBusy
  /** There is handwriting, and no model to read it with. */
  readonly needsModel = (): boolean =>
    this.lines.length > 0 && ['absent', 'getting'].includes(this.model.view.phase)

  readonly hits = (query: string): WritingHit[] => {
    const { tag } = this.model.view
    return tag === null
      ? []
      : writingHits(this.lines, (line) => this.model.reader.known(tag, line), query)
  }

  private tell(isBusy: boolean): void {
    this.isBusy = isBusy
    this.count++
    this.toldAt = performance.now()
    for (const listener of [...this.listeners]) listener()
  }

  /** The find bar is open until the returned function is called. */
  readonly open = (): (() => void) => {
    let abort = new AbortController()
    let rest: ReturnType<typeof setTimeout> | undefined
    const go = () => {
      abort.abort()
      const { signal } = (abort = new AbortController())
      void this.run(signal).catch(() => {
        // the engine cannot go on: what was read is found all the same
        if (!signal.aborted) this.tell(false)
      })
    }
    go()
    const stop = this.onEdits(() => {
      clearTimeout(rest)
      rest = setTimeout(go, REST_MS)
    })
    return () => {
      stop()
      clearTimeout(rest)
      abort.abort()
      this.lines = []
      this.isBusy = false
    }
  }

  private async run(signal: AbortSignal): Promise<void> {
    const { model } = this.source()
    if (!hasInk(this.source()) && mayNameMore(model)) {
      await lookInPacked(model)
      if (signal.aborted) return
    }
    if (!hasInk(this.source())) {
      if (this.lines.length > 0) {
        this.lines = []
        this.tell(false)
      }
      return
    }
    this.tell(true)
    const { saved, lang, nearPage } = this.source()
    saved.request([0])
    await until(saved.subscribe, () => saved.get(0) !== undefined, signal)
    const lines = await this.gather(signal)
    if (signal.aborted) return
    this.lines = lines
    if (lines.length === 0) return this.tell(false)

    const { phase } = await this.model.look(lang)
    if (signal.aborted) return
    if (phase === 'none') return this.tell(false)
    if (phase !== 'ready') {
      this.tell(false)
      await until(this.model.subscribe, () => this.model.view.phase === 'ready', signal)
      if (signal.aborted) return
    }
    this.tell(true)
    await this.model.reader.readAll(this.model.view.tag!, lines, {
      nearPage,
      signal,
      onRead: () => {
        if (performance.now() - this.toldAt >= TELL_MS) this.tell(true)
      },
    })
    if (!signal.aborted) this.tell(false)
  }

  private async gather(signal: AbortSignal): Promise<WrittenLine[]> {
    const { model, edits, saved, geomOf } = this.source()
    const lines: WrittenLine[] = []
    let since = performance.now()
    for (let page = 0; page < model.pages.length + edits.blankPages.length; page++) {
      if (performance.now() - since > STRETCH_MS) {
        await new Promise((go) => setTimeout(go, 0))
        await penLifted()
        if (signal.aborted) return lines
        since = performance.now()
      }
      if (edits.deleted.has(page)) continue
      const strokes = pageInkStrokes({
        pageIndex: page,
        drawings: edits.drawings,
        saved: saved.get(page),
        annotDeletes: edits.annotDeletes,
        annotMoves: edits.annotMoves,
      })
      if (strokes.length > 0) lines.push(...writtenLines(page, strokes, geomOf(page)))
    }
    return lines
  }
}
