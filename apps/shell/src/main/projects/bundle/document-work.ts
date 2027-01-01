/**
 * Everything the reader does with a document, one request after the other. Runs in a worker
 * thread (`worker.ts`), and without one in tests. Never throws for what is in a document.
 */
import { compareValues, type CompareWith } from './changed-values'
import { hashFile, readDocumentFile, isSameVersion, type Refused } from './document-file'
import { readText, type IndexedText, type ReadText } from './document-text'
import type { TextUnit } from './files/types'
import { amountCellsIn, readLinkedCells, type AmountCell, type LinkedCell } from './linked-cells'
import { lookIn } from './look'
import { revise } from './revise/revise'
import { reviseWorkbook, type NeedsCommand, type Pass } from './revise/sheet'
import { isWorkbook } from './revise/sheet-view'
import type { DocumentView, Revised, ReviseInput, ViewPart } from './revise/types'
import { viewOf, type NotRevisable } from './revise/view'
import { rewriteDocument } from './rewrite'
import type {
  BundleDocument,
  CellReading,
  CompareResult,
  FileVersion,
  LookFor,
  LookResult,
  RewriteRequest,
  RewriteResult,
  ValuesResult,
} from './types'
import { findPlaces, prepareShared } from './values'
import type { SharedValue } from './values/types'
import { valuesIn } from './values-in'
import { WeightedCache } from './weighted-cache'

interface OfDocument {
  document: BundleDocument
  /** For a format the app does not change: its text, when the search index has it */
  indexed?: IndexedText
}

/** What was read of one version of a file, or why it was not */
export type Versioned<T> = { version: FileVersion; value: T } | Refused

export interface WorkRequests {
  look: OfDocument & { what: LookFor }
  values: OfDocument
  compare: { document: BundleDocument; what: CompareWith }
  amountCells: { document: BundleDocument; amounts: readonly number[] }
  readCells: { document: BundleDocument; cells: readonly LinkedCell[] }
  holdOld: { texts: readonly string[]; shared: readonly SharedValue[] }
  rewrite: { document: BundleDocument; request: RewriteRequest }
  hashOf: { path: string }
  view: { ext: string; bytes: Uint8Array; part?: ViewPart }
  /** `pass`: for a workbook, what came of the command so far */
  revise: { input: ReviseInput; pass?: Pass }
}

export interface WorkAnswers {
  look: LookResult
  values: ValuesResult
  compare: CompareResult
  amountCells: Versioned<AmountCell[]>
  readCells: Versioned<CellReading[] | null>
  holdOld: boolean[]
  rewrite: RewriteResult
  hashOf: string | null
  view: DocumentView | NotRevisable
  revise: Revised | NeedsCommand
}

export type WorkKind = keyof WorkRequests
export type Work = { [K in WorkKind]: { kind: K } & WorkRequests[K] }[WorkKind]

/** Weight of the texts that stay in memory: about 50 MB */
const TEXTS_WEIGHT = 25_000_000
/** What a unit takes beside its characters */
const UNIT_WEIGHT = 150

/** More than anybody looks through; the answer would weigh on the app's own process */
const MOST_PLACES = 100_000

const weightOf = ({ units }: ReadText) =>
  units.reduce((sum, { text }) => sum + text.length + UNIT_WEIGHT, 0)

/** Letters in parts look the same to a person, and are no other value */
const composed = (unit: TextUnit): TextUnit => ({ ...unit, text: unit.text.normalize('NFC') })

const asRefusal = ({ refused, version, hides }: Refused) =>
  ({ status: 'refused', why: refused, version, ...(hides && { hides }) }) as const

const holdsOld = (text: string, shared: readonly SharedValue[]): boolean =>
  text
    .split(/[\n\r\v\f\u2028\u2029]/)
    .some((line) =>
      findPlaces(line, shared).some(({ current, tier }) => !current && tier === 'sure'),
    )

export class DocumentWork {
  private readonly texts = new WeightedCache<ReadText>(TEXTS_WEIGHT)

  async answer(work: Work): Promise<WorkAnswers[WorkKind]> {
    switch (work.kind) {
      case 'look':
        return this.look(work)
      case 'values':
        return this.values(work)
      case 'compare':
        return this.compare(work)
      case 'amountCells':
        return this.workbook(work.document, (bytes) => amountCellsIn(bytes, work.amounts))
      case 'readCells':
        return this.workbook(work.document, (bytes) => readLinkedCells(bytes, work.cells))
      case 'holdOld':
        return this.holdOld(work)
      case 'rewrite':
        return this.rewrite(work)
      case 'hashOf':
        return hashFile(work.path)
      case 'view':
        return viewOf(work.ext, work.bytes, work.part)
      case 'revise':
        return isWorkbook(work.input.ext)
          ? reviseWorkbook(work.input, work.pass)
          : revise(work.input)
    }
  }

  private holdOld({ texts, shared }: WorkRequests['holdOld']): boolean[] {
    const items = prepareShared(shared)
    return texts.map((text) => holdsOld(text, items))
  }

  private async textOf({ document, indexed }: OfDocument): Promise<ReadText | Refused> {
    const known = this.texts.get(document.path)
    const isKnown = (version: FileVersion) =>
      known !== undefined && isSameVersion(known.version, version)
    if (known && indexed && isKnown(indexed.version)) return known
    const read = await readText(document, { ...(indexed && { indexed }), isKnown })
    if (read === null) return known!
    if ('refused' in read) this.texts.delete(document.path)
    else this.texts.set(document.path, read, weightOf(read))
    return read
  }

  private async look(work: WorkRequests['look']): Promise<LookResult> {
    const read = await this.textOf(work)
    if ('refused' in read) return asRefusal(read)
    const { version, hash, tracked, hides, units } = read
    const { places, near, keptGone } = lookIn(
      work.document,
      work.what.composed ? units.map(composed) : units,
      work.what,
    )
    if (places.length + near.length > MOST_PLACES) {
      return { status: 'refused', why: 'too-large', version }
    }
    return { status: 'ok', look: { version, hash, tracked, hides, places, near, keptGone } }
  }

  private async values(work: OfDocument): Promise<ValuesResult> {
    const read = await this.textOf(work)
    if ('refused' in read) return asRefusal(read)
    return { status: 'ok', found: { version: read.version, ...valuesIn(read.units) } }
  }

  private async compare({ document, what }: WorkRequests['compare']): Promise<CompareResult> {
    const read = await this.textOf({ document })
    if ('refused' in read) return asRefusal(read)
    return { status: 'ok', ...compareValues(read.units, what) }
  }

  private async workbook<T>(
    { path }: BundleDocument,
    read: (bytes: Uint8Array) => T,
  ): Promise<Versioned<T>> {
    const file = await readDocumentFile(path)
    return 'refused' in file ? file : { version: file.version, value: read(file.bytes!) }
  }

  private async rewrite({ document, request }: WorkRequests['rewrite']): Promise<RewriteResult> {
    const file = await readDocumentFile(document.path)
    if ('refused' in file) return { status: 'refused', why: file.refused }
    return rewriteDocument(document.ext, file.bytes!, request)
  }
}

/** The memory in an answer that can be handed over instead of being copied */
export function handedOver(answer: WorkAnswers[WorkKind]): ArrayBuffer[] {
  if (answer === null || typeof answer !== 'object') return []
  if ('held' in answer) return [answer.held.marks.buffer as ArrayBuffer]
  if ('draft' in answer) return [answer.draft.buffer as ArrayBuffer]
  if (!('after' in answer)) return []
  const { after } = answer
  const own = 'before' in answer ? [answer.before, after] : [after]
  return own.map(({ buffer }) => buffer as ArrayBuffer)
}
