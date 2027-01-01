/** The front of the worker threads for changing documents: it holds no document itself */
import type { WorkRunner } from '../worker-pool'
import { WorkFailed } from '../worker-pool'
import type { NeedsCommand, Pass } from './sheet'
import type { RunSheet } from './sheet-ops'
import type { DocumentView, Revised, ReviseInput, ViewPart } from './types'
import type { NotRevisable } from './view'

export interface Reviser {
  /**
   * The numbered lines of a document, or why it may not be changed. `part`: for a workbook whose
   * view says that there is more
   */
  view(ext: string, bytes: Uint8Array, part?: ViewPart): Promise<DocumentView | NotRevisable>
  /** An abort ends the command; what comes back then says nothing about the changes */
  revise(input: ReviseInput, signal?: AbortSignal): Promise<Revised>
}

export interface ReviserDeps {
  /** Never gets text of a document */
  log?(message: string, error?: unknown): void
  /** Formulas, empty cells and rows of workbooks; without it a change of those fails */
  runSheet?: RunSheet
}

const refusal = (problem: string) =>
  `The workbook does not take these changes together: ${problem}. Leave out what it names, or make fewer changes of rows.`

/** `runner`: the one the reader of the documents has, so that both share its threads */
export function reviserOver(runner: WorkRunner, { log, runSheet }: ReviserDeps = {}): Reviser {
  const failed = (what: string, error: unknown) => {
    log?.(`[bundle] a document could not be changed (${what})`, error)
    return error instanceof WorkFailed && error.why === 'memory'
  }
  /** Each pass leaves at least one change more out, so this ends */
  async function finish(
    input: ReviseInput,
    work: (pass?: Pass) => Promise<Revised | NeedsCommand>,
    signal?: AbortSignal,
  ): Promise<Revised> {
    let answer = await work()
    while (answer.status === 'command') {
      signal?.throwIfAborted()
      const { draft, run, skip } = answer
      const done = (await runSheet?.(draft, run, signal)) ?? { problem: 'there is no command' }
      if ('problem' in done) {
        const isSame = Buffer.compare(input.base, input.now) === 0
        if (!isSame || !runSheet) return { status: 'check-failed', why: done.problem }
        return { status: 'invalid', why: [{ change: 0, reason: refusal(done.problem) }] }
      }
      answer = await work({ applied: done, skip })
    }
    return answer
  }
  return {
    async view(ext, bytes, part) {
      try {
        return await runner.run<'view'>(
          { kind: 'view', ext, bytes, ...(part && { part }) },
          { size: bytes.length },
        )
      } catch (error) {
        // a worker that was lost says nothing about the document: it may be read the next time
        return { refused: failed('view', error) ? 'too-large' : 'locked' }
      }
    },
    async revise(input, signal) {
      const size = input.base.length + input.now.length
      try {
        return await finish(
          input,
          (pass) =>
            runner.run<'revise'>({ kind: 'revise', input, ...(pass && { pass }) }, { size }),
          signal,
        )
      } catch (error) {
        if (signal?.aborted) return { status: 'check-failed', why: 'stopped' }
        if (failed('revise', error)) return { status: 'refused', why: 'too-large' }
        return { status: 'check-failed', why: 'the worker was lost' }
      }
    },
  }
}
