/**
 * Changes a document as an AI asked for it, in memory and without a document engine: texts
 * and lines, never the look of them. What a person did to the file since the AI read it stays
 * as it is; a change that would touch it is told as left.
 */
import { owned } from '../rewrite'
import { madeBy } from './made'
import { leftOf, placeSteps } from './place'
import { reviseWorkbook } from './sheet'
import { isWorkbook } from './sheet-view'
import { stepsOf } from './steps'
import type { LeftChange, Revised, ReviseInput } from './types'
import { openDocument } from './view'
import { sha256, Writing } from './writing'

/** For a workbook only what the command is not needed for: the rest is done by `Reviser` */
export async function revise(input: ReviseInput): Promise<Revised> {
  const { ext, base, now, changes } = input
  if (isWorkbook(ext)) {
    const revised = await reviseWorkbook(input)
    if (revised.status !== 'command') return revised
    return { status: 'check-failed', why: 'the command is needed' }
  }
  const was = await openDocument(ext, base)
  if ('refused' in was) return { status: 'refused', why: was.refused }
  const isSame = Buffer.compare(base, now) === 0
  const document = isSame ? was : await openDocument(ext, now)
  if ('refused' in document) return { status: 'refused', why: document.refused }

  const { steps, wrong } = stepsOf(was, changes)
  if (wrong.length > 0) return { status: 'invalid', why: wrong }
  try {
    const placed = isSame ? { steps, left: [] } : placeSteps(was, document, steps)
    const writing = new Writing(document, placed.steps)
    const written = writing.write()
    const { refused } = writing
    if (isSame && refused.length > 0) {
      const why = refused.map(({ step: { change }, reason }) => ({ change, reason }))
      return { status: 'invalid', why: why.sort((a, b) => a.change - b.change) }
    }
    // the AI is not there any more to ask for something else
    const left: LeftChange[] = [
      ...placed.left,
      ...refused.map(({ step }) => leftOf(document, step, step.line)),
    ]
    if (!written) return { status: 'nothing', left }
    const after = owned(written.bytes)
    return {
      status: 'ok',
      after,
      afterHash: sha256(after),
      ...madeBy(document, writing.steps, written),
      left,
    }
  } catch (error) {
    return { status: 'check-failed', why: error instanceof Error ? error.message : String(error) }
  }
}
