import type { AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import type { CannotChange, WorkStop } from '@genoffice/project-store/work-api'
import type { Reviser } from '../../bundle/revise/reviser'
import { LINK_ADDED, type Change, type DocumentView, type Revised } from '../../bundle/revise/types'
import { fenced } from '../blocks'
import { failedStop } from '../stops'
import type { DocumentJob, DocumentWriter, MadeFile } from '../types'
import { BuildFailed } from './build-failed'
import { answers, listed, listOf, recordOf } from './command'
import { changeFields, changeWords, isAdding, notesOf, readChange } from './edit-changes'
import { readLines, type ReadPart } from './edit-view'

/**
 * Changes a document that exists, or a copy of one: the model reads its numbered lines and says
 * what is to be different. Every call is tried at once on the document as it was read, together
 * with everything gathered before, so that a mistake is told while there is somebody to mend it.
 */

export const READ_DOCUMENT_TOOL = 'read_document'
export const CHANGE_DOCUMENT_TOOL = 'change_document'

/** Of a copy the result is a file; of a document that is changed, the changes in the draft */
export type EditWriter = DocumentWriter<MadeFile | 'changes'>

/** The document cannot be changed any more */
export class Unchangeable extends Error {
  constructor(readonly stop: WorkStop) {
    super('the document cannot be changed')
  }
}

const READ: AgentToolDef = {
  name: READ_DOCUMENT_TOOL,
  description:
    'Gives the lines of the document, each with its number: "12| text", in a table "12| r2c1: text" with its row and column, in a workbook "12| B3: text". A long document comes in parts, and the answer says how to go on. With "find", only the lines around those words.',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'integer', description: 'First line, when not from the beginning' },
      to: { type: 'integer', description: 'Last line, when not to the end' },
      find: { type: 'string', description: 'Plain words that stand in the document' },
    },
  },
}

const PAIRS =
  '{"at", "text"} gives a line a new text; {"after", "add"} puts paragraphs in; {"remove"} takes one out; {"rowAfter", "cells"} puts a table row in; {"removeRow"} takes one out'
const WORKBOOK_PAIRS =
  '{"sheet", "cell", "value"} gives a cell a value or a formula; {"sheet", "rowsAfter", "count", "cells"} puts rows in; {"sheet", "removeRows"} takes rows out; {"at", "text"} is for lines that are no cells'

const changeTool = (isWorkbook: boolean): AgentToolDef => ({
  name: CHANGE_DOCUMENT_TOOL,
  description: `Says what is to be different, as a list. Each change is an object that does one thing: ${isWorkbook ? WORKBOOK_PAIRS : PAIRS}. Call it as often as you need: the changes are gathered. When one of a call cannot be made, none of that call is kept and the answer says why.`,
  inputSchema: {
    type: 'object',
    properties: {
      changes: {
        type: 'array',
        description: 'Only the fields that belong to the one thing a change does',
        items: { type: 'object', properties: changeFields(isWorkbook) },
      },
      done: {
        type: 'boolean',
        description:
          'true with the last changes, or with "changes": [] when nothing is left to change',
      },
      startOver: {
        type: 'boolean',
        description: 'true throws away what was gathered before this call',
      },
    },
    required: ['changes'],
  },
})

const LINES = `- "text" is the whole line as it is to read. Send only lines that change.
- A line is one paragraph. Where it shows "  | " the paragraph has a line break: write it as a line break in the text. More paragraphs go into "add".
- A new row looks like the one it comes after. Its "cells" are the texts from left to right. A merged cell that reaches further down grows by itself and is skipped there. A row without any text is allowed.
Example: {"changes": [{"at": 12, "text": "Lunch is a buffet."}, {"after": 14, "add": ["Bring a cup."]}, {"rowAfter": 31, "cells": ["Snacks", "40,000"]}, {"remove": 52}], "done": true}`

const FORMATS: Record<DocumentJob['format'], string> = {
  docx: LINES,
  hwpx: LINES,
  hwp: LINES,
  md: `${LINES}
- The signs of Markdown (#, -, 1., |, **) are part of the text: keep them as they are. A table row is one line.
- \ufffc stands for an address, a tag or a piece of code. Leave each one where it is. No new web address can be written, neither as a link nor as text.`,
  pptx: `${LINES}
- A slide does not grow with its text. Keep a new text about as long as the old one, and put paragraphs in only where another one goes.`,
  xlsx: `- Name cells by sheet and address, always as you read them: the numbers of rows stay the same whatever you put in or take out.
- Numbers are plain JSON numbers: 1200000. A percentage is a text with its sign: "25%". A date is a text: "2026-03-02". The cell keeps its look.
- Change what a formula works with, not its result. Only what cannot be worked out is typed in.
- New rows look like the rows beside them. A sum that ends in the row they come after takes them in by itself; a chart and a rule for colours do not, only rows put in further up count there.
- A formula names cells by their addresses, C2:C9, and works with this workbook only.
Example: {"changes": [{"sheet": "Budget", "cell": "B3", "value": 1200000}, {"sheet": "Budget", "rowsAfter": 5, "count": 1, "cells": [{"A": "Snacks", "B": 40000, "C": "=B{row}*2"}]}], "done": true}`,
}

/** Characters of the gathered changes a run that goes on is told */
const GATHERED_CHARS = 60_000
const GATHERED_TEXT_CHARS = 400

function gatheredText(changes: readonly Change[]): string {
  if (changes.length === 0) return ''
  const lines: string[] = []
  let left = GATHERED_CHARS
  for (const change of changes) {
    const line = changeWords(change, GATHERED_TEXT_CHARS)
    left -= line.length
    if (left < 0) break
    lines.push(line)
  }
  const more = changes.length - lines.length
  return `
### Gathered so far
This work was stopped before and goes on now. These changes are kept: do not send them again, only what is missing. A line changed again takes the later text.
${fenced('work-draft', lines.join('\n') + (more > 0 ? `\nand ${more} more` : ''))}`
}

const promptOf = (format: DocumentJob['format'], gathered: readonly Change[]): string =>
  `## Changing the document (\`${READ_DOCUMENT_TOOL}\`, \`${CHANGE_DOCUMENT_TOOL}\`)
- Read it with ${READ_DOCUMENT_TOOL} first: all of it, or in a very long one the parts that matter. "find" shows where a word stands.
- The numbers belong to the document as it was when you began. They stay the same whatever you change, and ${READ_DOCUMENT_TOOL} always shows it that way, with a mark on the lines you changed.
- Then call ${CHANGE_DOCUMENT_TOOL}. The last call has done true. When nothing has to be different, send "changes": [] with done true.
${FORMATS[format]}${gatheredText(gathered)}`

/** A worker that was lost says nothing about the document */
export function stopOf(why: CannotChange): WorkStop {
  if (why === 'gone') return { why }
  return why === 'locked'
    ? failedStop('build', 'the document could not be read')
    : { why: 'cannot', cannot: why }
}

/** What one answer tells again */
const TOLD_CHANGES = 20
const TOLD_CHARS = 80

function toldAgain(changes: readonly Change[]): string {
  const more = changes.length - TOLD_CHANGES
  const lines = changes.slice(0, TOLD_CHANGES).map((change) => changeWords(change, TOLD_CHARS))
  return [...lines, ...(more > 0 ? [`and ${more} more`] : [])].join('\n')
}

/** Tries whose result did not pass the checks before the run gives up */
const MOST_UNPROVEN = 3

const isTrue = (value: unknown): boolean => value === true || value === 'true'
const lineIn = (value: unknown): number | undefined => {
  const line = value === null || value === '' ? NaN : Math.trunc(Number(value))
  return line > 0 ? line : undefined
}

interface Gathered {
  changes: readonly Change[]
  /** The document with them in it */
  bytes: Uint8Array
}

/** Reads the document before the first model call. Rejects with `Unchangeable`. `signal`: of the run */
export async function openEditor(
  job: Pick<DocumentJob, 'how' | 'format' | 'draft'>,
  base: Uint8Array,
  reviser: Reviser,
  signal?: AbortSignal,
): Promise<EditWriter> {
  const { format } = job
  const view = await reviser.view(format, base)
  if ('refused' in view) throw new Unchangeable(stopOf(view.refused))
  const revise = (changes: readonly Change[], stop?: AbortSignal): Promise<Revised> =>
    reviser.revise({ ext: format, base, now: base, changes }, stop)
  const kept = listOf(recordOf(job.draft).changes) as Change[]
  const again = kept.length > 0 ? await revise(kept, signal) : null
  // what an earlier run gathered is of no use when it does not fit
  const start: Gathered =
    again?.status === 'ok' ? { changes: kept, bytes: again.after } : { changes: [], bytes: base }
  /** The first part of a large workbook is here; every other one is read when it is asked for */
  const viewFor = async ({ from = 1, find }: ReadPart): Promise<DocumentView | null> => {
    const isWhole = view.next === undefined
    if (isWhole || (!find?.trim() && from === 1)) return view
    const part = await reviser.view(format, base, { from, ...(find?.trim() && { find }) })
    return 'refused' in part ? null : part
  }
  return editorOf(job, viewFor, base, start, revise)
}

function editorOf(
  { how, format }: Pick<DocumentJob, 'how' | 'format'>,
  viewFor: (part: ReadPart) => Promise<DocumentView | null>,
  base: Uint8Array,
  start: Gathered,
  revise: (changes: readonly Change[], stop?: AbortSignal) => Promise<Revised>,
): EditWriter {
  const isCopy = how === 'copy'
  const tools = [READ, changeTool(format === 'xlsx')]
  let gathered = start
  let made: MadeFile | 'changes' | null = null
  let unproven = 0
  let isAsWasTold = false
  let last: Promise<unknown> = Promise.resolve()

  const read = async (call: AgentToolCall): Promise<ToolExecution> => {
    const { say, refuse } = answers(call)
    const { find } = call.input
    const wanted = {
      from: lineIn(call.input.from),
      to: lineIn(call.input.to),
      find: typeof find === 'string' ? find : undefined,
    }
    const view = await viewFor(wanted)
    if (!view) return refuse('This part could not be read just now. Send the same call again.')
    const part = readLines(view, wanted, notesOf(gathered.changes))
    return 'problem' in part ? refuse(part.problem) : say(part.text)
  }

  const change = async (call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> => {
    const { ok, say, refuse } = answers(call)
    if (made) return say('This is finished already. End with your short last words.')
    const again =
      'Nothing of this call was kept. Send all of its changes again, with these put right:'
    const given = listOf(call.input.changes).map(readChange)
    const wrong = given.flatMap((one, n) =>
      typeof one === 'string' ? [`change ${n + 1}: ${one}`] : [],
    )
    if (wrong.length > 0) return refuse(`${again}\n${listed(wrong)}`)
    const asked = given as Change[]
    const isDone = isTrue(call.input.done)
    const isOver = isTrue(call.input.startOver)
    if (asked.length === 0 && !isDone && !isOver) {
      return refuse(
        '"changes" holds no change. Send at least one, or done true when nothing is left to change.',
      )
    }

    const before = isOver ? [] : gathered.changes
    const known = new Set(before.filter(isAdding).map((one) => JSON.stringify(one)))
    const news = asked.flatMap((one, n) =>
      known.has(JSON.stringify(one)) ? [] : [{ change: one, place: n + 1 }],
    )
    if (news.length > 0 || isOver) {
      const all = [...before, ...news.map((one) => one.change)]
      const result: Revised =
        all.length > 0 ? await revise(all, signal) : { status: 'nothing', left: [] }
      if (signal?.aborted) return refuse('stopped')
      switch (result.status) {
        case 'refused':
          throw new Unchangeable(stopOf(result.why))
        case 'check-failed':
          if (++unproven >= MOST_UNPROVEN) throw new BuildFailed(result.why)
          return refuse(
            result.why === LINK_ADDED
              ? 'Nothing of this call was kept: it holds a web address or a link that is not in the document, so send it again without that.'
              : 'Nothing of this call was kept: the app could not prove that only these places would change. Send fewer changes at once, or say it in another way.',
          )
        case 'invalid': {
          const reasons = result.why.map(({ change: n, reason }) => {
            const own = news[n - before.length]
            const which = own ? `change ${own.place}` : 'gathered before'
            return `${which} (${changeWords(all[n]!, TOLD_CHARS)}): ${reason}`
          })
          return refuse(`${again}\n${listed(reasons)}`)
        }
        case 'nothing':
          gathered = { changes: [], bytes: base }
          break
        case 'ok':
          gathered = { changes: all, bytes: result.after }
      }
      unproven = 0
    }

    const { changes, bytes } = gathered
    if (!isDone) {
      if (changes.length === 0)
        return ok('The document reads like this already. Nothing is gathered.')
      const twice = asked.length - news.length
      return ok(
        [
          `Kept. Changes gathered: ${changes.length}.`,
          ...(twice > 0 ? [`Gathered before, so not put in twice: ${twice}.`] : []),
          ...(news.length > 0 ? [toldAgain(news.map((one) => one.change))] : []),
          'Go on, or send "changes": [] with done true when nothing is left.',
        ].join('\n'),
      )
    }
    if (isCopy && changes.length === 0 && !isAsWasTold) {
      isAsWasTold = true
      return refuse(
        'Nothing of the copy is different, so it would be the old document under a new name. Send what has to change. Only if the person wants it exactly as it is, send this call again.',
      )
    }
    made = isCopy ? { bytes, format } : 'changes'
    const result = isCopy ? 'The new document is made' : 'The changes are complete'
    return ok(
      `${changes.length === 0 ? 'Nothing is changed' : result}. End now with one to three short sentences for the person.`,
    )
  }

  return {
    prompt: promptOf(format, start.changes),
    tools,
    get made() {
      return made
    },
    draft: () => ({ changes: gathered.changes }),
    execute(call, signal) {
      if (call.name === READ_DOCUMENT_TOOL) return read(call)
      if (call.name !== CHANGE_DOCUMENT_TOOL) {
        return Promise.resolve(answers(call).refuse(`There is no tool ${call.name}.`))
      }
      // a program may call twice at once, and each call builds on the one before
      const turn = last.then(() => change(call, signal))
      last = turn.catch(() => undefined)
      return turn
    },
  }
}
