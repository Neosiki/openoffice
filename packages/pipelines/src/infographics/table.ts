/**
 * Values quoted from a table. In running text a value follows its name; in a
 * table the row's name stands in its first cells and the column's name in the
 * header, so from the second number column on the first number after the row's
 * name is another column's. A cell backs a row here only when both its row and
 * its column are named by the request, in the words of the table.
 */
import type { InfographicRow } from './request'
import { matchForm, numberTokens, occurrences, sameForm } from './text'

const SEPARATOR = /^[\s|:+-]*$/

/**
 * The cells of one line as the app's readers write tables: `a | b`, Markdown
 * rows and tabs. Only a Markdown row has outer bars: a line that begins with a
 * space and a bar has an empty first cell, and a long run of empty cells is
 * written as its count.
 */
function cellsOf(line: string): string[] | null {
  if (line.includes('\t')) return line.split('\t').map(matchForm)
  if (!line.includes('|')) return null
  const markdown = /^\|(.*)\|\s*$/.exec(line)
  return (markdown ? markdown[1]! : line).split('|').flatMap((text) => {
    const cell = matchForm(text)
    const run = /^\((\d{1,5}) empty\)$/.exec(cell)
    return run ? Array<string>(Number(run[1])).fill('') : [cell]
  })
}

interface Table {
  /** what stands above the header, a unit note for example */
  above: string
  header: string[]
  rows: Array<{ form: string; cells: string[] }>
}

const filled = (cells: string[]) => cells.filter(Boolean).length > cells.length / 2

/**
 * Runs of table lines. The header is the first line with more than half of its
 * cells filled; a later such line without any number starts a table of its own.
 */
function tablesOf(text: string): Table[] {
  const out: Table[] = []
  let table: Table | null = null
  let above: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const cells = cellsOf(line)
    if (cells && line.includes('-') && SEPARATOR.test(line)) continue
    const names = cells !== null && filled(cells) && !cells.some((c) => numberTokens(c).length > 0)
    if (cells && table && !names) {
      table.rows.push({ form: matchForm(line).replace(/^\| ?| ?\|$/g, ''), cells })
    } else if (cells && filled(cells)) {
      table = { above: matchForm(above.join(' ')), header: cells, rows: [] }
      out.push(table)
    } else {
      if (table) above = []
      table = null
      if (line.trim()) above = [...above.slice(-1), line]
    }
  }
  return out
}

/** `part` stands in `text` with no letter or digit of its own right beside it. */
const quotes = (text: string, part: string) =>
  occurrences(text, part).some(
    ([start, end]) =>
      !/[\p{L}\p{N}]$/u.test(text.slice(0, start)) && !/^[\p{L}\p{N}]/u.test(text.slice(end)),
  )

const bareName = (header: string) => header.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '')
const squash = (text: string) => text.replace(/[\s|]+/g, '')

/**
 * Whether a table of `texts` states this row's value in a line the evidence
 * quotes (`evidence` is in `matchForm` and was found in every text): true, the
 * reason why not when only the name of the value's column is missing, or null
 * when no table has it.
 */
export function tableBacks(
  row: InfographicRow,
  title: string,
  evidence: string,
  texts: readonly string[],
): true | string | null {
  if (row.value === null) return null
  const said = [row.label, row.period].map(sameForm).filter(Boolean)
  if (said.length === 0) return null
  const prose = sameForm(`${title} ${row.text}`)
  const unit = squash(matchForm(row.unit))
  let unnamed: string | null = null

  for (const { above, header, rows } of texts.flatMap(tablesOf)) {
    const quoted = rows.filter(({ form }) => quotes(evidence, form))
    for (const { cells } of quoted) {
      for (const [at, cell] of cells.entries()) {
        const numbers = numberTokens(cell)
        const head = header[at] ?? ''
        if (numbers.length !== 1 || numbers[0]!.value !== row.value || !head) continue
        const heads = [head, bareName(head)].map(sameForm).filter(Boolean)
        const others = cells.filter((name, i) => i !== at && name !== '').map(sameForm)
        const inRow = said.filter((name) => others.includes(name))
        const inHead = said.filter((name) => heads.includes(name))
        if (said.some((name) => !inRow.includes(name) && !inHead.includes(name))) continue
        // the row goes by its first cell when the request names only the column
        const first = sameForm(cells[0] ?? '')
        if (inRow.length === 0 && !(at > 0 && first && prose.includes(first))) continue
        // the same names on another quoted line with another number: which one is meant?
        const twin = quoted.some(
          (other) =>
            numberTokens(other.cells[at] ?? '')[0]?.value !== row.value &&
            inRow.length > 0 &&
            inRow.every((name) => other.cells.map(sameForm).includes(name)),
        )
        if (twin) continue

        const written =
          squash(cell.slice(numbers[0]!.end)) || squash(cell.slice(0, numbers[0]!.start))
        if (
          written
            ? written !== unit
            : unit && !squash(`${head} ${above} ${evidence}`).includes(unit)
        )
          continue
        const stated = numberTokens(matchForm(`${evidence} ${head}`)).map((token) => token.value)
        if (
          numberTokens(matchForm(`${row.text} ${row.unit}`)).some((n) => !stated.includes(n.value))
        )
          continue
        if (inHead.length > 0 || heads.some((name) => prose.includes(name))) return true
        unnamed = head
      }
    }
  }
  return unnamed === null
    ? null
    : `In the table quoted here ${row.value} stands in the column "${unnamed}", which the request does not name; name that column in the title, the text or the period, or take the value of the column you mean.`
}
