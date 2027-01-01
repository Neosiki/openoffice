/**
 * Changes the cells and rows of a workbook. What only takes other characters or figures is
 * changed where it stands. Formulas, cells that were empty and rows go through the command, for
 * the formulas have to be worked out: that runs elsewhere, so the work comes in two passes.
 */
import { editDocument } from '../files'
import type { TextEdit } from '../files/types'
import { owned } from '../rewrite'
import { madeBy } from './made'
import { leftOf } from './place'
import { withLetters, withLooks } from './sheet-look'
import { madeInSheets } from './sheet-made'
import {
  planSheets,
  type SheetDone,
  type SheetPlan,
  type SheetRun,
  type TextCell,
} from './sheet-ops'
import { leftAdd, leftCell, leftRemove, placeSheetSteps } from './sheet-place'
import { LosesCells, proveSheets } from './sheet-prove'
import { sheetStepsOf, type SheetSteps } from './sheet-steps'
import { openWorkbook, type OpenWorkbook } from './sheet-view'
import type { Wrong } from './steps'
import type { LeftChange, Revised, ReviseInput } from './types'
import { openDocument, type OpenDocument } from './view'
import { changedWords } from './words'
import type { Written } from './write'
import { sha256, Writing } from './writing'

/** The command has to do this to the draft; then the work goes on with what it gave */
export interface NeedsCommand {
  status: 'command'
  draft: Uint8Array
  run: SheetRun
  /** Changes left out by now, for the next pass */
  skip: number[]
}

export interface Pass {
  applied?: SheetDone
  skip?: readonly number[]
}

const editsFor = (cells: readonly TextCell[], whole: boolean): TextEdit[] =>
  cells.flatMap(({ unitId, was, now }) =>
    changedWords(was, now, whole).map(({ start, end, from, to }) => ({
      unitId,
      start,
      end,
      text: now.slice(from, to),
    })),
  )

/** The changes of texts and figures in place; null when a cell does not take one so */
function inPlace(bytes: Uint8Array, { edits, typed }: SheetPlan): Uint8Array | null {
  if (edits.length === 0 && typed.length === 0) return bytes
  for (const whole of [false, true]) {
    try {
      return editDocument('xlsx', bytes, editsFor(edits, whole), typed)
    } catch {
      // the next way
    }
  }
  return null
}

const isEmpty = ({ cells, adds, removes, texts }: SheetSteps) =>
  cells.length + adds.length + removes.length + texts.length === 0

/** Takes the changes out that nobody can make in this file */
function without(
  book: OpenWorkbook,
  steps: SheetSteps,
  skip: readonly number[],
): { steps: SheetSteps; left: LeftChange[] } {
  const isOut = ({ change }: { change: number }) => skip.includes(change)
  const isIn = (step: { change: number }) => !isOut(step)
  const { cells, adds, removes, texts } = steps
  return {
    steps: {
      cells: cells.filter(isIn),
      adds: adds.filter(isIn),
      removes: removes.filter(isIn),
      texts: texts.filter(isIn),
    },
    left: [
      ...cells.filter(isOut).map((step) => leftCell(book, step)),
      ...adds.filter(isOut).map((step) => leftAdd(book, step)),
      ...removes.filter(isOut).map((step) => leftRemove(book, step)),
      ...texts.filter(isOut).map((step) => leftOf(book.document, step, step.line)),
    ],
  }
}

/** The command takes about 65 microseconds for each cell of the workbook at each place where rows move */
const MOST_MOVED = 2_000_000

function movesTooMuch({ grid }: OpenWorkbook, { run }: SheetPlan): boolean {
  const places = run?.rows.length ?? 0
  if (places < 2) return false
  let cells = 0
  for (const { rows } of grid.sheets) for (const row of rows.values()) cells += row.size
  return places * cells > MOST_MOVED
}

interface Texts {
  document: OpenDocument
  bytes: Uint8Array
  written: Written | null
  writing: Writing
}

/** Text boxes, headers and the like: in place, and nothing about the cells changes */
async function writeTexts(document: OpenDocument, steps: SheetSteps['texts']): Promise<Texts> {
  const writing = new Writing(document, steps)
  const written = writing.write()
  if (!written) return { document, bytes: document.bytes, written, writing }
  const opened = await openDocument('xlsx', written.bytes)
  if ('refused' in opened) throw new Error('the new texts cannot be read')
  return { document: opened, bytes: written.bytes, written, writing }
}

export async function reviseWorkbook(
  { base, now, changes }: ReviseInput,
  { applied, skip = [] }: Pass = {},
): Promise<Revised | NeedsCommand> {
  const opened = await openDocument('xlsx', base)
  if ('refused' in opened) return { status: 'refused', why: opened.refused }
  const isSame = Buffer.compare(base, now) === 0
  const openedNow = isSame ? opened : await openDocument('xlsx', now)
  if ('refused' in openedNow) return { status: 'refused', why: openedNow.refused }

  const was = openWorkbook(opened)
  const book = isSame ? was : openWorkbook(openedNow)
  const { steps: asked, wrong } = sheetStepsOf(was, changes)
  if (wrong.length > 0) return { status: 'invalid', why: wrong }

  /** The AI mends its mistakes while it is there; afterwards such a change is left */
  const refuse = (errors: readonly Wrong[]) => {
    if (isSame)
      return { status: 'invalid' as const, why: [...errors].sort((a, b) => a.change - b.change) }
    const more = errors.map(({ change }) => change).filter((change) => !skip.includes(change))
    if (more.length === 0) throw new Error('the formulas of the file give errors')
    return reviseWorkbook({ ext: 'xlsx', base, now, changes }, { skip: [...skip, ...more] })
  }

  try {
    const placed = isSame ? { steps: asked, left: [] } : placeSheetSteps(was, book, asked)
    const { steps, left: skipped } = without(book, placed.steps, skip)
    const left = [...placed.left, ...skipped]
    if (isEmpty(steps)) return { status: 'nothing', left }

    const texts = await writeTexts(book.document, steps.texts)
    const { refused } = texts.writing
    if (refused.length > 0) {
      return await refuse(refused.map(({ step: { change }, reason }) => ({ change, reason })))
    }
    let plan = planSheets(book, texts.document, steps)
    let draft = inPlace(texts.bytes, plan)
    if (!draft) {
      plan = planSheets(book, texts.document, steps, true)
      draft = inPlace(texts.bytes, plan)
    }
    if (!draft) throw new Error('the cells do not take their new values')
    if (plan.lost.length > 0) {
      const { change: removal } = steps.removes[0]!
      return await refuse(
        plan.lost.map(({ sheet, cell, formula, change = removal }) => ({
          change,
          reason: `The formula =${formula} of ${cell} on "${sheet}" reads a cell of the rows to be removed. Give that cell another formula in the same call, or keep the row.`,
        })),
      )
    }
    if (movesTooMuch(book, plan)) {
      const reason =
        'This workbook is large, and moving rows at so many places takes too long. Put rows in and take them out at fewer places.'
      return await refuse(
        [...steps.adds, ...steps.removes].map(({ change }) => ({ change, reason })),
      )
    }
    const sent = plan.run ? withLetters(draft) : draft
    if (plan.run && !applied) {
      return { status: 'command', draft: owned(sent), run: plan.run, skip: [...skip] }
    }

    const after = plan.run ? withLooks(applied!.bytes, sent, plan.layouts) : sent
    let proven: ReturnType<typeof proveSheets>
    try {
      proven = proveSheets(sent, after, steps, plan, applied)
    } catch (error) {
      if (!(error instanceof LosesCells) || steps.removes.length === 0) throw error
      const reason =
        'A chart or a name of the workbook shows only these rows. Give the cells other values instead.'
      return await refuse(steps.removes.map(({ change }) => ({ change, reason })))
    }
    if (proven.errors.length > 0) return await refuse(proven.errors)

    const { made, moved } = madeInSheets(book.grid, proven.grid, steps, plan)
    const other = texts.written && madeBy(book.document, texts.writing.steps, texts.written)
    const bytes = owned(after)
    return {
      status: 'ok',
      after: bytes,
      afterHash: sha256(bytes),
      made: [...made, ...(other?.made ?? [])],
      left,
      moved: [...moved, ...(other?.moved ?? [])],
    }
  } catch (error) {
    return { status: 'check-failed', why: error instanceof Error ? error.message : String(error) }
  }
}
