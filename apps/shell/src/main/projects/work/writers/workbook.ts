import { writeFile } from 'node:fs/promises'
import type { AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import type { CreateWriter, DocumentWriter, MadeFile, MakeDeps } from '../types'
import {
  answers,
  CommandFailed,
  listOf,
  safeBytes,
  recordOf,
  withCommand,
  type Command,
} from './command'
import { layOutWorkbook, type WorkbookLayout } from './workbook-layout'
import { COLUMN_KINDS, readSheet, WORKBOOK_LIMITS, type WorkbookSheet } from './workbook-sheet'

/**
 * An Excel workbook, written as tables: the model names the columns and gives the rows, the
 * app places the cells, computes the formulas and gives the sheets their look (spec 4).
 */

const CELL = 'A text, a number, null for an empty cell, or {"value", "kind"}'

const WRITE_WORKBOOK: AgentToolDef = {
  name: 'write_workbook',
  description:
    'Writes the sheets of the workbook and makes the file. A problem comes back with its sheet, row and column: send only the sheets to fix, under the same names; the others are kept.',
  inputSchema: {
    type: 'object',
    properties: {
      sheets: {
        type: 'array',
        maxItems: WORKBOOK_LIMITS.sheets,
        description: 'In the order they appear. A sheet with "columns": [] is taken out again',
        items: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: `At most ${WORKBOOK_LIMITS.sheetName} characters, none of [ ] : * ? / \\`,
            },
            columns: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string', description: 'Heading, different from the others' },
                  kind: {
                    type: 'string',
                    enum: [...COLUMN_KINDS],
                    description:
                      'text (also years, phone numbers, IDs); integer (counts, scores); amount (money); percent; date',
                  },
                  width: { type: 'number', description: 'Optional: characters that must fit' },
                  formula: {
                    type: 'string',
                    description:
                      'Optional: the formula of every row, such as "=[Price]*[Count]". Its cells in "rows" are null',
                  },
                },
                required: ['title', 'kind'],
              },
            },
            rows: {
              type: 'array',
              description:
                'One list per row, its cells in the order of the columns. No heading row and no total row',
              items: { type: 'array', items: { description: CELL } },
            },
            total: {
              type: 'object',
              description: 'Optional: a last row the app adds up',
              properties: {
                label: { type: 'string', description: 'Its word in the first column' },
                columns: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Titles to add up. Never a unit price or an average',
                },
              },
              required: ['label', 'columns'],
            },
          },
          required: ['name', 'columns', 'rows'],
        },
      },
      more: {
        type: 'boolean',
        description:
          'true when further sheets follow in another call. The file is made once it is not true',
      },
    },
    required: ['sheets'],
  },
}

const PROMPT = `Write the workbook with write_workbook. You give the content, the app gives the look: header row, column widths, number formats, total row, printing on A4.
- One table per sheet. Its columns come first; every row has one cell per column. No title lines, notes or empty columns inside the table.
- Numbers are plain JSON numbers without units or separators: 1200000. A percent is a text: "25%". A date is a text: "2026-03-02".
- Let the app calculate. Whatever follows from other cells is a formula, never a number you worked out yourself.
- In a formula, [Title] is the cell of that column in the same row and [Sheet!Title] is the whole column of a sheet, the same one included, without its total row. "=[Price]*[Count]" as the formula of a column fills it. "=SUM([Food!Amount])" on another sheet adds up a column. Addresses such as B2 work too: the header is row 1, the first row is row 2.
- A row that sums up another sheet can mix kinds: {"value": "=SUM([Food!Amount])", "kind": "amount"}.
- Only a cell and the "formula" of a column start with "=". A title, a label or a text never does.
- Formulas use the cells of this workbook only: no links, no other files, no web functions.
- What nobody told you stays ○○○ in its cell, also in a number or date column.
Example: {"sheets": [{"name": "Food", "columns": [{"title": "Item", "kind": "text"}, {"title": "Price", "kind": "amount"}, {"title": "Count", "kind": "integer"}, {"title": "Amount", "kind": "amount", "formula": "=[Price]*[Count]"}], "rows": [["Water", 500, 120, null], ["Snacks", 3000, 120, null]], "total": {"label": "Total", "columns": ["Amount"]}}]}`

interface Kept {
  /** As the model sent it: a draft is read again like a new call */
  raw: unknown
  sheet: WorkbookSheet
}

const SHOWN_PROBLEMS = 20

function listed(problems: readonly string[]): string {
  const more = problems.length - SHOWN_PROBLEMS
  return (
    problems
      .slice(0, SHOWN_PROBLEMS)
      .map((problem) => `- ${problem}`)
      .join('\n') + (more > 0 ? `\n- and ${more} more` : '')
  )
}

export const createWorkbookWriter: CreateWriter = (deps, draft): DocumentWriter => {
  /** By lower-case name: Excel does not tell "Food" from "food" */
  const kept = new Map<string, Kept>()
  let made: MadeFile | null = null

  /** Keeps the sheets without a problem and returns the problems of the others */
  const take = (raws: readonly unknown[]): string[] =>
    raws.flatMap((raw, i) => {
      const { sheet, problems } = readSheet(raw)
      const key = sheet.name.toLowerCase()
      if (sheet.name && Array.isArray(recordOf(raw).columns) && sheet.columns.length === 0) {
        kept.delete(key)
        return []
      }
      if (sheet.columns.length === 0) problems.push('needs "columns"')
      if (!kept.has(key) && kept.size >= WORKBOOK_LIMITS.sheets)
        problems.push(`a workbook has at most ${WORKBOOK_LIMITS.sheets} sheets`)
      if (problems.length === 0) kept.set(key, { raw, sheet })
      return problems.map(
        (problem) => `${sheet.name ? `"${sheet.name}"` : `sheet ${i + 1}`}, ${problem}`,
      )
    })
  take(listOf(recordOf(draft).sheets))
  const resumed = names()

  function names(): string {
    return [...kept.values()].map(({ sheet }) => `"${sheet.name}"`).join(', ')
  }

  async function write(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> {
    const { ok, say, refuse } = answers(call)
    if (made) return say('The workbook is already made. Nothing more to write.')
    const problems = take(listOf(call.input.sheets))
    const holds = kept.size ? `Kept so far: ${names()}.` : ''
    if (problems.length)
      return refuse(
        `Not made yet. Fix these and send only the sheets they are in:\n${listed(problems)}\n${holds}`,
      )
    if (kept.size === 0) return refuse('"sheets" holds no sheet. Send at least one.')
    if (call.input.more === true) return ok(`${holds} Send the next sheets.`)

    const sheets = [...kept.values()].map(({ sheet }) => sheet)
    const size = sheets.reduce((n, { rows, columns }) => n + rows.length * columns.length, 0)
    if (size > WORKBOOK_LIMITS.cells)
      return refuse(
        `The workbook has ${size} cells; at most ${WORKBOOK_LIMITS.cells} fit. Send shorter sheets under the same names.`,
      )
    const layout = layOutWorkbook(sheets)
    if (layout.problems.length)
      return refuse(
        `Not made yet. These formulas cannot be written. Send the sheets they are in again:\n${listed(layout.problems)}`,
      )
    try {
      const result = await build(deps, layout, signal)
      if ('errors' in result)
        return refuse(
          `Not made yet. These formulas give an error. Send the sheets they are in again:\n${listed(result.errors)}\nWhere a value may be missing or zero, say what to show instead: =IFERROR(…, "-"). #NAME? means a function the app does not know: use a common one.`,
        )
      made = { bytes: result.bytes, format: 'xlsx' }
      return ok(`The workbook is made. Sheets: ${names()}.`)
    } catch (error) {
      if (!(error instanceof CommandFailed)) throw error
      return refuse(
        `The app could not make the file: ${error.message}. The sheets are kept. Fix what the message names, or call write_workbook once more with "sheets": [] to try again.`,
      )
    }
  }

  return {
    prompt: resumed
      ? `${PROMPT}\nThis work was stopped before and goes on now. Sheets already written and kept: ${resumed}. Send the ones that are missing; "sheets": [] makes the file of what is there.`
      : PROMPT,
    tools: [WRITE_WORKBOOK],
    async execute(call, signal) {
      return call.name === WRITE_WORKBOOK.name
        ? write(call, signal)
        : answers(call).refuse(`There is no tool ${call.name}.`)
    },
    get made() {
      return made
    },
    draft: () => ({ sheets: [...kept.values()].map(({ raw }) => raw) }),
  }
}

type Built = { bytes: Uint8Array } | { errors: string[] }

function build(deps: MakeDeps, layout: WorkbookLayout, signal?: AbortSignal): Promise<Built> {
  return withCommand(deps, signal, async (command) => {
    const [table, looks, book] = ['table.json', 'looks.json', 'book.xlsx'].map(command.path)
    await writeFile(table!, JSON.stringify({ sheets: layout.tables }), 'utf8')
    await command.run(['create', '--type', 'xlsx', '--from', table!, '--out', book!])
    if (layout.formulas.size) {
      const errors = await formulaErrors(command, book!, layout)
      if (errors.length) return { errors }
    }
    await writeFile(looks!, JSON.stringify(layout.looks), 'utf8')
    await command.run(['sheet', 'apply', book!, '--ops', looks!])
    return { bytes: await safeBytes(command, 'book.xlsx') }
  })
}

/** What the workbook engine makes of the formulas: errors, and what it cannot compute at all */
async function formulaErrors(
  command: Command,
  book: string,
  { formulas }: WorkbookLayout,
): Promise<string[]> {
  const { detail } = await command.run([
    'sheet',
    'recalc',
    book,
    '--out',
    command.path('checked.xlsx'),
  ])
  const found: [address: string, error: string][] = Object.entries(recordOf(detail?.errors))
    .flatMap(([error, cells]) => listOf(cells).map((at): [string, string] => [String(at), error]))
    .concat(
      listOf(detail?.uncomputed).map((at) => [String(at), 'the app cannot read this formula']),
    )
  const failed = new Set(found.map(([address]) => address))
  const failedColumns = new Set([...failed].map((address) => address.replace(/\d+$/, '')))
  // one wrong cell spoils every formula that reads it: name the first cause, not all that follow
  const follows = (address: string) =>
    formulas.get(address)?.reads.some((read) => failed.has(read) || failedColumns.has(read))
  const causes = found.filter(([address]) => !follows(address))
  return (causes.length ? causes : found).map(([address, error]) => {
    const formula = formulas.get(address)
    return formula
      ? `${formula.place} (${address}): ${error} from ${formula.source}`
      : `${address}: ${error}`
  })
}
