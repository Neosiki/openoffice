/**
 * Reads a formula into a tree, for the formulas this app calculates itself
 * (formula-compile.ts). Whatever is not plain worksheet formula (other
 * workbooks, spilled ranges) gives null: Univer's engine or the file's own
 * result has those cells.
 */
import { columnIndex } from '@genoffice/xlsx-gateway/domain/cell-address'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import type { CellRows } from './formula-areas'
import { canonicalFunctionName } from './formula-functions'
import { cellOfScalar, FormulaError, formulaError, type Scalar } from './formula-scalars'

export type BinaryOperator =
  '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<>' | '<' | '>' | '<=' | '>='

/** One corner of a reference; null: the whole line (A:A has no row). */
export interface RangeNode {
  readonly kind: 'range'
  /** null: the sheet of the formula itself */
  readonly sheet: string | null
  readonly startRow: number | null
  readonly endRow: number | null
  readonly startColumn: number | null
  readonly endColumn: number | null
  /** Whether the row moves along when the formula is filled down. */
  readonly startMoves: boolean
  readonly endMoves: boolean
}

/** An array constant, {1,2;3,4}: cells that are on no sheet. */
export interface ArrayNode {
  readonly kind: 'array'
  readonly text: string
  readonly cells: CellRows
  readonly height: number
  readonly width: number
}

export type FormulaNode =
  | { readonly kind: 'value'; readonly value: Scalar }
  | RangeNode
  | ArrayNode
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'negate' | 'plus' | 'percent' | 'group'; readonly of: FormulaNode }
  | {
      readonly kind: 'binary'
      readonly operator: BinaryOperator
      readonly left: FormulaNode
      readonly right: FormulaNode
    }
  /** An argument left empty is null: IF(A1,,1) */
  | {
      readonly kind: 'call'
      readonly name: string
      readonly args: readonly (FormulaNode | null)[]
    }

/**
 * What the name of a table stands for, with what is in the brackets behind it
 * (null: there are none); null: it is no table, or that is not known.
 */
export type NameReader = (name: string, inside: string | null) => FormulaNode | null

const SPACE = /[ \t\r\n]+/y
const TEXT = /"((?:[^"]|"")*)"/y
const ERROR = /#(?:N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)/iy
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
const OPERATOR = /<>|<=|>=|[-+*/^&=<>%(),]/y
const SHEET = /(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!/uy
const CELLS =
  /(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})(?::(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6}))?(?![\p{L}\p{N}_.(!:[])/uy
const COLUMNS = /\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![\p{L}\p{N}_.(!:[])/uy
const ROWS = /(\$?)([1-9]\d{0,6}):(\$?)([1-9]\d{0,6})(?![\p{L}\p{N}_.(!:[])/uy
const NAME = /[\p{L}_\\][\p{L}\p{N}_.\\?]*/uy
/// One of the values of an array constant, and what follows it.
const ITEM = new RegExp(
  [
    `\\s*(?:${TEXT.source}|(${ERROR.source})|(TRUE|FALSE)`,
    `([-+]?\\s*${NUMBER.source}))\\s*([,;}])`,
  ].join('|'),
  'iy',
)

const PRECEDENCE: Record<string, number> = {
  '=': 1,
  '<>': 1,
  '<': 1,
  '>': 1,
  '<=': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
}
/** Far past what anyone writes; keeps a damaged file from exhausting the stack. */
const MAX_DEPTH = 200

class Unreadable extends Error {}

/** Excel reads 15 digits of a number and takes the others for 0. */
function literalNumber(text: string): number {
  let digits = 0
  const kept = text.replace(/[eE].*|[0-9]/g, (part) => {
    if (part.length > 1 || /e/i.test(part)) return part
    if (digits > 0 || part !== '0') digits += 1
    return digits > 15 ? '0' : part
  })
  return Number(kept)
}

class Reader {
  private at = 0
  private depth = 0

  constructor(
    private readonly text: string,
    private readonly tables: NameReader | undefined,
  ) {}

  formula(): FormulaNode {
    const node = this.expression(0)
    this.space()
    if (this.at < this.text.length) throw new Unreadable()
    return node
  }

  private match(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at
    const found = pattern.exec(this.text)
    if (found) this.at = pattern.lastIndex
    return found
  }

  private space(): void {
    this.match(SPACE)
  }

  /** The operator that comes next, without taking it. */
  private peek(): string | undefined {
    this.space()
    const { at } = this
    const operator = this.match(OPERATOR)?.[0]
    this.at = at
    return operator
  }

  private take(operator: string): boolean {
    if (this.peek() !== operator) return false
    this.at += operator.length
    return true
  }

  private expression(above: number): FormulaNode {
    if (++this.depth > MAX_DEPTH) throw new Unreadable()
    let left = this.prefixed()
    for (;;) {
      const operator = this.peek()
      const precedence = operator === undefined ? undefined : PRECEDENCE[operator]
      if (precedence === undefined || precedence <= above) break
      this.at += operator!.length
      const right = this.expression(precedence)
      left = { kind: 'binary', operator: operator as BinaryOperator, left, right }
    }
    this.depth -= 1
    return left
  }

  /** A sign binds tighter than ^: -2^2 is 4. */
  private prefixed(): FormulaNode {
    if (++this.depth > MAX_DEPTH) throw new Unreadable()
    let node: FormulaNode
    if (this.take('-')) node = { kind: 'negate', of: this.prefixed() }
    else if (this.take('+')) node = { kind: 'plus', of: this.prefixed() }
    else {
      node = this.operand()
      while (this.take('%')) node = { kind: 'percent', of: node }
    }
    this.depth -= 1
    return node
  }

  private operand(): FormulaNode {
    if (this.take('(')) {
      const of = this.expression(0)
      if (!this.take(')')) throw new Unreadable()
      return { kind: 'group', of }
    }
    this.space()
    if (this.text[this.at] === '{') return this.array()
    const text = this.match(TEXT)
    if (text) return { kind: 'value', value: text[1]!.replaceAll('""', '"') }
    const error = this.match(ERROR)
    if (error) return { kind: 'value', value: formulaError(error[0].toUpperCase())! }
    const sheet = this.match(SHEET)
    const range = this.range(sheet ? (sheet[1]?.replaceAll("''", "'") ?? sheet[2]!) : null)
    if (range) return range
    if (sheet) {
      // A reference whose cells were deleted keeps its sheet: Sheet1!#REF!
      if (this.match(ERROR)) return { kind: 'value', value: FormulaError.REF }
      throw new Unreadable()
    }
    const number = this.match(NUMBER)
    if (number) return { kind: 'value', value: literalNumber(number[0]) }
    const name = this.match(NAME)?.[0]
    if (name === undefined) throw new Unreadable()
    const inside = this.text[this.at] === '[' ? this.bracketed() : null
    if (inside !== null || this.peek() !== '(') {
      const table = this.tables?.(name, inside)
      if (table) return table
      if (inside !== null) throw new Unreadable()
    }
    if (this.take('('))
      return { kind: 'call', name: canonicalFunctionName(name), args: this.args() }
    if (/^(?:TRUE|FALSE)$/i.test(name)) return { kind: 'value', value: name.length === 4 }
    return { kind: 'name', name: name.toLowerCase() }
  }

  private array(): ArrayNode {
    const start = this.at
    const rows: Exclude<Scalar, null>[][] = [[]]
    this.at += 1
    for (;;) {
      const item = this.match(ITEM)
      if (!item) throw new Unreadable()
      const [, text, error, flag, number, next] = item
      const value =
        text !== undefined
          ? text.replaceAll('""', '"')
          : error !== undefined
            ? formulaError(error.toUpperCase())!
            : flag !== undefined
              ? flag.length === 4
              : literalNumber(number!.replace(/\s/g, ''))
      rows.at(-1)!.push(value)
      if (next === '}') break
      if (next === ';') rows.push([])
    }
    const width = rows[0]!.length
    if (rows.some((row) => row.length !== width)) throw new Unreadable()
    const cells: CellRows = Object.fromEntries(
      rows.map((row, at) => [
        at,
        Object.fromEntries(row.map((value, to) => [to, cellOfScalar(value)])),
      ]),
    )
    const text = this.text.slice(start, this.at)
    return { kind: 'array', text, cells, height: rows.length, width }
  }

  /** What is in the brackets that begin here. An apostrophe takes a bracket its meaning. */
  private bracketed(): string {
    const start = this.at + 1
    let open = 0
    for (let at = this.at; at < this.text.length; at += 1) {
      const letter = this.text[at]
      if (letter === "'") at += 1
      else if (letter === '[') open += 1
      else if (letter === ']') open -= 1
      if (open > 0) continue
      this.at = at + 1
      return this.text.slice(start, at)
    }
    throw new Unreadable()
  }

  private args(): (FormulaNode | null)[] {
    if (this.take(')')) return []
    const args: (FormulaNode | null)[] = []
    for (;;) {
      const next = this.peek()
      args.push(next === ',' || next === ')' ? null : this.expression(0))
      if (this.take(')')) return args
      if (!this.take(',')) throw new Unreadable()
    }
  }

  private range(sheet: string | null): RangeNode | null {
    const startAt = this.at
    const cells = this.match(CELLS)
    if (cells) {
      const [, , column, pinned, row, , otherColumn, otherPinned, otherRow] = cells
      const first = { row: Number(row) - 1, column: columnIndex(column!), moves: pinned === '' }
      const second =
        otherRow === undefined
          ? first
          : {
              row: Number(otherRow) - 1,
              column: columnIndex(otherColumn!),
              moves: otherPinned === '',
            }
      if (
        first.row >= MAX_GRID_ROWS ||
        second.row >= MAX_GRID_ROWS ||
        first.column >= MAX_GRID_COLUMNS ||
        second.column >= MAX_GRID_COLUMNS
      ) {
        // Beyond the grid a bare identifier such as XFE1 can be a defined name.
        if (sheet !== null || otherColumn !== undefined || cells[0].includes('$'))
          throw new Unreadable()
        this.at = startAt
        return null
      }
      const [start, end] = first.row <= second.row ? [first, second] : [second, first]
      return {
        kind: 'range',
        sheet,
        startRow: start.row,
        endRow: end.row,
        startColumn: Math.min(first.column, second.column),
        endColumn: Math.max(first.column, second.column),
        startMoves: start.moves,
        endMoves: end.moves,
      }
    }
    const columns = this.match(COLUMNS)
    if (columns) {
      const [first, second] = [columnIndex(columns[1]!), columnIndex(columns[2]!)]
      if (Math.max(first, second) >= MAX_GRID_COLUMNS) throw new Unreadable()
      return {
        kind: 'range',
        sheet,
        startRow: null,
        endRow: null,
        startColumn: Math.min(first, second),
        endColumn: Math.max(first, second),
        startMoves: false,
        endMoves: false,
      }
    }
    const rows = this.match(ROWS)
    if (!rows) return null
    const first = { row: Number(rows[2]) - 1, moves: rows[1] === '' }
    const second = { row: Number(rows[4]) - 1, moves: rows[3] === '' }
    if (Math.max(first.row, second.row) >= MAX_GRID_ROWS) throw new Unreadable()
    const [start, end] = first.row <= second.row ? [first, second] : [second, first]
    return {
      kind: 'range',
      sheet,
      startRow: start.row,
      endRow: end.row,
      startColumn: null,
      endColumn: null,
      startMoves: start.moves,
      endMoves: end.moves,
    }
  }
}

/** The tree of a formula text with its leading `=`, or null. */
export function parseFormula(formula: string, tables?: NameReader): FormulaNode | null {
  try {
    return new Reader(formula.startsWith('=') ? formula.slice(1) : formula, tables).formula()
  } catch (error) {
    if (error instanceof Unreadable) return null
    throw error
  }
}

export function* nodesOf(node: FormulaNode): Generator<FormulaNode> {
  yield node
  if ('of' in node) yield* nodesOf(node.of)
  else if (node.kind === 'binary') {
    yield* nodesOf(node.left)
    yield* nodesOf(node.right)
  } else if (node.kind === 'call') {
    for (const arg of node.args) if (arg) yield* nodesOf(arg)
  }
}
