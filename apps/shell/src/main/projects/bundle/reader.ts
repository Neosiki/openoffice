/**
 * The reader of a project's documents as the app's main process has it: it looks up the
 * version of a file, answers from memory while neither the file nor the question changed,
 * and hands everything else to the worker threads. It opens no document itself.
 */
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import { MAX_BODY_CHARS } from '../../file-index/extract'
import { versionOf } from './document-file'
import { isReadFromIndex, type IndexedText } from './document-text'
import type { Versioned, Work, WorkAnswers } from './document-work'
import type {
  BundleDocument,
  BundleReader,
  CompareResult,
  FileVersion,
  LookResult,
  RewriteResult,
  ValuesResult,
} from './types'
import { WeightedCache } from './weighted-cache'
import { WorkerPool, WorkFailed, type WorkRunner } from './worker-pool'

export interface ReaderDeps {
  /**
   * The text the search index has for this version of a file, whole or cut at its limit;
   * null when it has none. Asked only for formats the app does not change.
   */
  indexedText?(path: string, version: FileVersion): Promise<string | null> | string | null
  /** Never gets text of a document */
  log?(message: string, error?: unknown): void
}

export interface BundleReaderOptions extends ReaderDeps {
  /** `import workerPath from './projects/bundle/worker?modulePath'` */
  workerPath: string
}

type Refusal = { status: 'refused'; why: DocumentRefusal; version: FileVersion | null }
type AboutDocument = 'look' | 'values' | 'amountCells' | 'readCells'
type Question<K extends AboutDocument> = Omit<
  Extract<Work, { kind: K }>,
  'kind' | 'document' | 'indexed'
>

/** Weight of the answers that stay in memory: places, values and cells */
const ANSWERS_WEIGHT = 50_000
/** Characters of a question or of lines that count as much as one place */
const CHARS_PER_WEIGHT = 300
/** Characters looked through in one request of `holdOld`: more would keep a worker for long */
const BATCH_CHARS = 2_000_000

const WORKBOOKS: ReadonlySet<string> = new Set(['xlsx', 'xlsm'])

/** These may be gone at the next try, with the file as it is */
const PASSING: ReadonlySet<DocumentRefusal> = new Set(['locked', 'gone'])

export const createBundleReader = ({ workerPath, ...deps }: BundleReaderOptions): BundleReader =>
  readerOver(new WorkerPool(workerPath), deps)

/**
 * A worker that crashed or gave no answer in time says nothing about the document: it may hold
 * anything, hide anything, and be read the next time. So this is never `damaged`, and never
 * remembered (`PASSING`).
 */
const refusalOf = <T extends DocumentRefusal>(error: unknown, otherwise: T): T | 'too-large' =>
  error instanceof WorkFailed && error.why === 'memory' ? 'too-large' : otherwise

function weightOf(answer: WorkAnswers[AboutDocument]): number {
  if ('refused' in answer) return 1
  if ('value' in answer) return 1 + (answer.value?.length ?? 0)
  if (answer.status === 'refused') return 1
  if ('look' in answer) return 1 + answer.look.places.length + answer.look.near.length
  return 1 + answer.found.values.length + (answer.found.lines.length * 16) / CHARS_PER_WEIGHT
}

/** The version an answer is about, and whether it may be given again */
function aboutVersion(answer: WorkAnswers[AboutDocument]): FileVersion | null {
  if ('refused' in answer) return PASSING.has(answer.refused) ? null : answer.version
  if ('value' in answer) return answer.version
  if (answer.status === 'refused') return PASSING.has(answer.why) ? null : answer.version
  return 'look' in answer ? answer.look.version : answer.found.version
}

export function readerOver(runner: WorkRunner, { indexedText, log }: ReaderDeps): BundleReader {
  const answers = new WeightedCache<WorkAnswers[AboutDocument]>(ANSWERS_WEIGHT)
  const running = new Map<string, Promise<WorkAnswers[AboutDocument]>>()
  let isClosed = false

  const failed = (kind: Work['kind'], error: unknown) => {
    if (!isClosed) log?.(`[bundle] a document could not be worked on (${kind})`, error)
  }

  async function textFromIndex(
    { path, ext }: BundleDocument,
    version: FileVersion,
  ): Promise<IndexedText | null> {
    if (!indexedText || !isReadFromIndex(ext)) return null
    try {
      const text = await indexedText(path, version)
      // a text cut at the limit of the index leaves out places
      return text === null || text.length >= MAX_BODY_CHARS ? null : { version, text }
    } catch (error) {
      log?.('[bundle] the search index gave no text', error)
      return null
    }
  }

  /** One question about a document. `refuse` puts a refusal into the form of its answer */
  async function ask<K extends AboutDocument>(
    kind: K,
    document: BundleDocument,
    question: Question<K>,
    refuse: (refusal: Refusal) => WorkAnswers[K],
  ): Promise<WorkAnswers[K]> {
    const version = await versionOf(document.path)
    if ('refused' in version) {
      return refuse({ status: 'refused', why: version.refused, version: version.version })
    }
    const about = JSON.stringify([kind, document.path, document.relPath, question])
    const keyFor = ({ mtimeMs, size }: FileVersion) => `${mtimeMs} ${size} ${about}`
    const key = keyFor(version)
    const known = answers.get(key) ?? running.get(key)
    // the key names the kind
    if (known) return known as WorkAnswers[K] | Promise<WorkAnswers[K]>

    const work = async (): Promise<WorkAnswers[K]> => {
      let answer: WorkAnswers[K]
      try {
        const indexed =
          kind === 'look' || kind === 'values' ? await textFromIndex(document, version) : null
        const asked = { kind, document, ...question, ...(indexed && { indexed }) }
        answer = await runner.run<K>(asked as unknown as Extract<Work, { kind: K }>, {
          path: document.path,
          size: version.size,
        })
      } catch (error) {
        failed(kind, error)
        answer = refuse({ status: 'refused', why: refusalOf(error, 'locked'), version })
        if (isClosed) return answer
      }
      const read = aboutVersion(answer)
      if (read)
        answers.set(keyFor(read), answer, weightOf(answer) + about.length / CHARS_PER_WEIGHT)
      return answer
    }
    const answer = work().finally(() => running.delete(key))
    running.set(key, answer)
    return answer
  }

  const cellsRefused = ({ why, version }: Refusal) => ({ refused: why, version })
  const valueOf = <T>(answer: Versioned<T>): T | null => ('refused' in answer ? null : answer.value)

  return {
    look: (document, { shared, kept, linked, composed }) =>
      // only what counts, whatever else the items carry: a new name is no new question
      ask<'look'>(
        'look',
        document,
        {
          what: {
            shared: shared.map(({ id, kind, value, currency, short, was }) => ({
              id,
              kind,
              value,
              currency,
              short,
              was,
            })),
            kept,
            linked: linked.map(({ sheet, cell }) => ({ sheet, cell })),
            ...(composed && { composed }),
          },
        },
        (refusal): LookResult => refusal,
      ),

    values: (document) => ask<'values'>('values', document, {}, (refusal): ValuesResult => refusal),

    // what stood there before is part of the question, so no answer serves twice
    async compare(document, what): Promise<CompareResult> {
      const version = await versionOf(document.path)
      if ('refused' in version) {
        return { status: 'refused', why: version.refused, version: version.version }
      }
      try {
        return await runner.run<'compare'>(
          { kind: 'compare', document, what },
          { path: document.path, size: version.size },
        )
      } catch (error) {
        failed('compare', error)
        return { status: 'refused', why: refusalOf(error, 'locked'), version }
      }
    },

    async amountCells(document, amounts) {
      if (!WORKBOOKS.has(document.ext) || amounts.length === 0) return []
      return valueOf(await ask('amountCells', document, { amounts }, cellsRefused)) ?? []
    },

    async readCells(document, cells) {
      if (!WORKBOOKS.has(document.ext)) return null
      if (cells.length === 0) return []
      return valueOf(await ask('readCells', document, { cells }, cellsRefused))
    },

    async holdOld(texts, shared) {
      const out: boolean[] = []
      while (out.length < texts.length) {
        const batch: string[] = []
        let chars = 0
        for (let n = out.length; n < texts.length && chars < BATCH_CHARS; n++) {
          batch.push(texts[n]!)
          chars += texts[n]!.length
        }
        try {
          out.push(...(await runner.run<'holdOld'>({ kind: 'holdOld', texts: batch, shared })))
        } catch (error) {
          failed('holdOld', error)
          out.push(...batch.map(() => false))
        }
      }
      return out
    },

    async rewrite(document, request): Promise<RewriteResult> {
      const version = await versionOf(document.path)
      if ('refused' in version) return { status: 'refused', why: version.refused }
      try {
        return await runner.run<'rewrite'>(
          { kind: 'rewrite', document, request },
          { path: document.path, size: version.size },
        )
      } catch (error) {
        failed('rewrite', error)
        return { status: 'refused', why: refusalOf(error, 'write-failed') }
      }
    },

    async hashOf(path) {
      try {
        return await runner.run<'hashOf'>({ kind: 'hashOf', path })
      } catch (error) {
        failed('hashOf', error)
        return null
      }
    },

    close() {
      isClosed = true
      runner.close()
    },
  }
}
