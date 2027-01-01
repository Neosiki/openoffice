/**
 * Formulas calculated by the app itself. Univer's engine takes 0.2 ms and a
 * couple of kilobytes for each formula, so a column of them filled down a large
 * sheet costs it minutes. Here a formula and everything it was filled into is
 * one function of the row, and what the rows have in common is worked out once
 * (formula-areas.ts).
 *
 * Only functions whose results were compared with Excel's are here. A formula
 * with anything else does not compile, and Univer's engine calculates it.
 */
import { numfmt } from '@univerjs/core'

import {
  Area,
  lowerBound,
  Totals,
  type Findings,
  type Host,
  type SheetView,
  type WorkbookView,
} from './formula-areas'
import {
  nodesOf,
  type ArrayNode,
  type BinaryOperator,
  type FormulaNode,
  type RangeNode,
} from './formula-parse'
import {
  compareScalars,
  criterionOf,
  datePartsOf,
  daySerial,
  digits15,
  FormulaError,
  hasWildcard,
  isError,
  LAST_DAY,
  sameText,
  textNumber,
  toBoolean,
  toNumber,
  toText,
  UNSURE,
  wildcardPattern,
  type Criterion,
  type MatchKey,
  type Scalar,
} from './formula-scalars'
import * as statistics from './formula-statistics'
import { comparableInAnyWidth } from './text-order'

/** The value of the formula in a row. Throws UNSURE where Excel's is not known. */
export type Evaluate = (row: number) => Scalar
type Argument = FormulaNode | null
type Operand = { readonly area: Area } | { readonly value: Evaluate }
/** The results of a calculation that has several. */
type Results = { readonly cells: (row: number) => Iterable<Scalar[]> | FormulaError }

class Unsupported extends Error {}

const finite = (value: number): Scalar => (Number.isFinite(value) ? value : FormulaError.NUM)

function power(base: number, exponent: number): Scalar {
  if (base === 0 && exponent === 0) return FormulaError.NUM
  if (base === 0 && exponent < 0) return FormulaError.DIV
  // Excel has a real cube root of -8, and its own way to get there.
  if (base < 0 && !Number.isInteger(exponent)) throw UNSURE
  return finite(base ** exponent)
}

const ARITHMETIC: Partial<Record<BinaryOperator, (a: number, b: number) => Scalar>> = {
  '+': (a, b) => finite(a + b),
  '-': (a, b) => finite(a - b),
  '*': (a, b) => finite(a * b),
  '/': (a, b) => (b === 0 ? FormulaError.DIV : finite(a / b)),
  '^': power,
}
/// Excel takes the last step of a sum that all but cancels out for 0, at the end
/// of a formula and in SUM.
const CANCELS = 2 ** -49
const settled = (result: number, last: number): number =>
  Math.abs(result) < Math.abs(last) * CANCELS ? 0 : result

const COMPARISON: Partial<Record<BinaryOperator, (order: number) => boolean>> = {
  '=': (order) => order === 0,
  '<>': (order) => order !== 0,
  '<': (order) => order < 0,
  '>': (order) => order > 0,
  '<=': (order) => order <= 0,
  '>=': (order) => order >= 0,
}

const MAX_TEXT = 32_767
const joined = (text: string): Scalar => (text.length > MAX_TEXT ? FormulaError.VALUE : text)

type Built = (c: Compiler, args: readonly Argument[]) => Evaluate

/** The first error among the values, or null. */
const errorIn = (...values: readonly Scalar[]): FormulaError | null => values.find(isError) ?? null

export class Compiler {
  /**
   * The ranges read cell by cell so far, where a formula runs over ranges
   * (SUMPRODUCT); null outside of such a one.
   */
  private over: Area[] | null = null
  /** In such a one a range is still the one cell it has for the row; only constants have several. */
  private onlyConstants = false
  private down = 0
  private across = 0

  constructor(
    readonly host: Host,
    readonly view: WorkbookView,
    readonly findings: Findings,
    /** A range where one cell is wanted has a result for each of its cells. */
    readonly spills: boolean,
  ) {}

  formula(node: FormulaNode): Evaluate {
    const ends = node.kind === 'binary' && (node.operator === '+' || node.operator === '-')
    const evaluate = ends ? this.binary(node, true) : this.value(node)
    return (row) => {
      const value = evaluate(row)
      return value === null || value === 0 ? 0 : value
    }
  }

  value(node: Argument): Evaluate {
    if (node === null) return () => null
    switch (node.kind) {
      case 'value': {
        const { value } = node
        return () => value
      }
      case 'group':
        return this.value(node.of)
      case 'plus':
        return this.value(node.of)
      case 'negate':
        return this.number(node.of, (value) => -value)
      case 'percent':
        return this.number(node.of, (value) => value / 100)
      case 'name':
        return this.value(this.named(node.name))
      case 'range':
      case 'array':
        return this.cell(node)
      case 'binary':
        return this.binary(node)
      case 'call': {
        const build = FUNCTIONS[node.name]
        if (!build) throw new Unsupported(node.name)
        return build(this, node.args)
      }
    }
  }

  private named(name: string): FormulaNode {
    const body = this.view.names.get(name)
    // A name may lead to itself; nodesOf over names would not end.
    if (!body || [...nodesOf(body)].some(({ kind }) => kind === 'name')) throw new Unsupported(name)
    return body
  }

  /** The range an argument names, or null when it is a value. */
  area(node: Argument): Area | null {
    if (node?.kind === 'group') return this.area(node.of)
    if (node?.kind === 'name') return this.area(this.named(node.name))
    if (node?.kind === 'array') return this.constants(node)
    if (node?.kind !== 'range') return null
    const sheet = node.sheet === null ? this.host.sheet : this.view.sheet(node.sheet)
    if (!sheet) throw new Unsupported('sheet')
    return new Area(sheet, node, this.host, this.findings)
  }

  /** An array constant is a sheet of its own, with nothing else on it. */
  private constants({ text, cells, height, width }: ArrayNode): Area {
    const [lastRow, lastColumn] = [height - 1, width - 1]
    const all = {
      ...{ kind: 'range' as const, sheet: null, startMoves: false, endMoves: false },
      ...{ startRow: 0, endRow: lastRow, startColumn: 0, endColumn: lastColumn },
    }
    const sheet = { id: text, rows: cells, lastRow, lastColumn }
    return new Area(sheet, all, this.host, this.findings)
  }

  range(node: Argument): Area {
    const area = this.area(node)
    if (!area) throw new Unsupported('range')
    return area
  }

  private cell(node: RangeNode | ArrayNode): Evaluate {
    const area = this.range(node)
    const { left } = area
    if (area.isCell) return (row) => area.at(row).read(area.first, left)
    const isConstant = node.kind === 'array'
    if (this.over && (isConstant || !this.onlyConstants)) {
      const place = this.placeIn(area)
      return (row) => area.read(...place(row))
    }
    // A range where one cell is wanted stands for its cell in the same row, or
    // the same column (files store the @ of =@A:A that way).
    if (this.spills || isConstant) throw new Unsupported('range as a value')
    const { column } = this.host
    if (area.width === 1) {
      return (row) => {
        area.at(row)
        const inside = row >= area.first && row < area.first + area.rowCount
        return inside ? area.read(row, left) : FormulaError.VALUE
      }
    }
    if (area.height === 1 && column >= left && column <= area.right) {
      return (row) => area.read(area.at(row).first, column)
    }
    throw new Unsupported('range as a value')
  }

  number(node: Argument, use: (value: number) => Scalar): Evaluate {
    const evaluate = this.value(node)
    return (row) => {
      const value = evaluate(row)
      if (typeof value === 'number') return use(value)
      const number = toNumber(value)
      return typeof number === 'number' ? use(number) : number
    }
  }

  numbers(nodes: readonly Argument[], use: (...values: number[]) => Scalar): Evaluate {
    const evaluate = nodes.map((node) => this.value(node))
    return (row) => {
      const values: number[] = []
      for (const one of evaluate) {
        const number = toNumber(one(row))
        if (typeof number !== 'number') return number
        values.push(number)
      }
      return use(...values)
    }
  }

  text(node: Argument, use: (value: string) => Scalar): Evaluate {
    const evaluate = this.value(node)
    return (row) => {
      const text = toText(evaluate(row))
      return typeof text === 'string' ? use(text) : text
    }
  }

  private binary(node: Extract<FormulaNode, { kind: 'binary' }>, ends = false): Evaluate {
    const left = this.value(node.left)
    const right = this.value(node.right)
    const calculate = ARITHMETIC[node.operator]
    if (calculate) {
      const operate = ends
        ? (a: number, b: number): Scalar => {
            const result = calculate(a, b)
            return isError(result)
              ? result
              : settled(result as number, Math.min(Math.abs(a), Math.abs(b)))
          }
        : calculate
      return (row) => {
        const a = left(row)
        const b = right(row)
        if (typeof a === 'number' && typeof b === 'number') return operate(a, b)
        const x = toNumber(a)
        if (typeof x !== 'number') return x
        const y = toNumber(b)
        return typeof y === 'number' ? operate(x, y) : y
      }
    }
    const holds = COMPARISON[node.operator]
    if (holds) {
      const equality = node.operator === '=' || node.operator === '<>'
      return (row) => {
        const a = left(row)
        const b = right(row)
        if (isError(a)) return a
        if (isError(b)) return b
        // Whether two texts are equal is known where their order is not.
        if (equality && typeof a === 'string' && typeof b === 'string') {
          return sameText(a, b) === (node.operator === '=')
        }
        return holds(compareScalars(a, b))
      }
    }
    return (row) => {
      const a = toText(left(row))
      if (typeof a !== 'string') return a
      const b = toText(right(row))
      return typeof b === 'string' ? joined(a + b) : b
    }
  }

  /** `several`: the function also takes the results of a calculation over ranges. */
  operands(args: readonly Argument[]): Operand[]
  operands(args: readonly Argument[], several: true): (Operand | Results)[]
  operands(args: readonly Argument[], several = false): (Operand | Results)[] {
    if (args.length === 0 || args.includes(null)) throw new Unsupported('arguments')
    return args.map((arg) => {
      const area = this.area(arg)
      if (area) return { area }
      const before = this.over?.length
      let value: Evaluate
      try {
        value = this.value(arg)
      } catch (error) {
        // It has one result for each cell of a range, or of an array constant.
        if (!several || this.over || !(error instanceof Unsupported)) throw error
        return { cells: this.results(arg!) }
      }
      // All results of a calculation over a range would go in here at once.
      if (this.over?.length !== before) throw new Unsupported('array')
      return { value }
    })
  }

  private results(node: FormulaNode): Results['cells'] {
    this.onlyConstants = !this.spills
    try {
      return this.overCells([node], (cells) => cells())
    } finally {
      this.onlyConstants = false
    }
  }

  /** The totals of the operands; `value` adds the value of one that is not a range. */
  totals(
    args: readonly Argument[],
    use: (totals: Totals) => Scalar,
    value: (totals: Totals, value: Scalar) => void = addArgument,
  ): Evaluate {
    const operands = this.operands(args, true)
    const only = operands.length === 1 ? operands[0]! : null
    if (only && 'area' in only) return (row) => use(only.area.at(row).totals())
    return (row) => {
      const all = new Totals()
      for (const operand of operands) {
        if ('value' in operand) {
          value(all, operand.value(row))
          continue
        }
        if ('cells' in operand) {
          const cells = operand.cells(row)
          if (cells instanceof FormulaError) all.add(cells)
          else for (const [result] of cells) all.add(result ?? 0)
          continue
        }
        const part = operand.area.at(row).totals()
        all.sum += part.sum
        if (part.numbers > 0) all.lastNumber = part.lastNumber
        all.numbers += part.numbers
        all.filled += part.filled
        all.blankTexts += part.blankTexts
        all.min = Math.min(all.min, part.min)
        all.max = Math.max(all.max, part.max)
        all.error ??= part.error
      }
      return use(all)
    }
  }

  /** The row and column of the cell looked at, of a range that a formula runs over. */
  placeIn(area: Area): (row: number) => readonly [row: number, column: number] {
    if (area.isCell) return (row) => [area.at(row).first, area.left]
    if (!this.over) throw new Unsupported('range')
    this.over.push(area)
    // One row goes with each row of the other ranges, and so does one column.
    const [tall, wide] = [area.height !== 1, area.width !== 1]
    return (row) => [
      area.at(row).first + (tall ? this.down : 0),
      area.left + (wide ? this.across : 0),
    ]
  }

  /** Calculates `nodes` for each of the `count` cells of the ranges they are about. */
  overCells<Result>(
    nodes: readonly FormulaNode[],
    use: (cells: () => Generator<Scalar[]>, count: number) => Result,
  ): (row: number) => Result | FormulaError {
    if (this.over) throw new Unsupported('nested')
    const areas: Area[] = []
    const sizes: Size[] = []
    const parts = nodes.map((node) => {
      this.over = []
      const part = this.value(node)
      areas.push(...this.over)
      sizes.push(sizeOver(this.over))
      this.over = null
      return part
    })
    const { height, width } = sizes[0]!
    if (sizes.some((size) => size.height !== height || size.width !== width)) {
      const single = parts.filter((_part, at) => sizes[at]!.height * sizes[at]!.width === 1)
      return (row) => errorIn(...single.map((part) => part(row))) ?? FormulaError.VALUE
    }
    // Of whole columns, one row past the last stands for all that are empty.
    const endless = height === Infinity
    const rows = endless ? Math.max(...areas.map(({ sheet }) => sheet.lastRow)) + 2 : height
    return (row) => {
      const cells = function* (this: Compiler): Generator<Scalar[]> {
        for (let down = 0; down < rows; down += 1) {
          for (let across = 0; across < width; across += 1) {
            this.down = down
            this.across = across
            yield parts.map((part) => part(row))
          }
        }
      }
      return use(cells.bind(this), height * width)
    }
  }

  /** Functions Excel does not run cell by cell in a plain formula. */
  whole(): void {
    if (this.over) throw new Unsupported('array')
  }

  /** The value of an argument; a range stands for its first cell. */
  first(node: Argument): Evaluate {
    const area = this.area(node)
    return area ? (row) => area.at(row).read(area.first, area.left) : this.value(node)
  }

  /** The numbers of functions that once were an add-in: these do not take ranges. */
  addInNumbers(nodes: readonly Argument[], use: (...values: number[]) => Scalar): Evaluate {
    if (nodes.some((node) => this.area(node)?.isCell === false)) throw new Unsupported('range')
    return this.numbers(nodes, use)
  }
}

interface Size {
  readonly height: number
  readonly width: number
}

/** How many results a calculation over these ranges has. */
function sizeOver(areas: readonly Area[]): Size {
  const along = (sizes: readonly number[]): number => {
    const longer = [...new Set(sizes)].filter((size) => size !== 1)
    if (longer.length > 1 || longer.some(Number.isNaN)) throw new Unsupported('shape')
    return longer[0] ?? 1
  }
  return {
    height: along(areas.map(({ height }) => height)),
    width: along(areas.map(({ width }) => width)),
  }
}

function addArgument(totals: Totals, value: Scalar): void {
  const number = toNumber(value)
  totals.add(number)
}

const count = (args: readonly Argument[], least: number, most = least): void => {
  if (args.length < least || args.length > most) throw new Unsupported('argument count')
}

/** The value of an argument known before the calculation; undefined when left out. */
function constant(arg: Argument | undefined): Scalar | undefined {
  if (arg === undefined) return undefined
  if (arg === null) return null
  if (arg.kind === 'negate' && arg.of.kind === 'value' && typeof arg.of.value === 'number') {
    return -arg.of.value
  }
  if (arg.kind !== 'value') throw new Unsupported('constant')
  return arg.value
}

/** Numbers of the arguments as Excel wants them: the last ones may be left out. */
const numeric =
  (use: (...values: number[]) => Scalar, least: number, most = least): Built =>
  (c, args) => {
    count(args, least, most)
    return c.numbers(args, use)
  }

const addIn =
  (use: (...values: number[]) => Scalar, args: number): Built =>
  (c, given) => {
    count(given, args)
    return c.addInNumbers(given, use)
  }

const textual =
  (use: (text: string) => Scalar): Built =>
  (c, args) => {
    count(args, 1)
    return c.text(args[0]!, use)
  }

const test =
  (use: (value: Scalar) => boolean): Built =>
  (c, args) => {
    count(args, 1)
    const value = c.value(args[0]!)
    return (row) => use(value(row))
  }

/** Rounds away what a number has past its 15th digit first, as Excel does. */
function rounded(value: number, places: number, how: (size: number) => number): Scalar {
  const digits = Math.trunc(places)
  const scale = 10 ** Math.abs(digits)
  if (!Number.isFinite(scale)) {
    if (digits > 0 || value === 0) return value
    // Only rounding away from zero would require an unrepresentable multiple.
    return how(Number.MIN_VALUE) === 0 ? 0 : FormulaError.NUM
  }
  const size = digits15(Math.abs(digits < 0 ? value / scale : value * scale))
  if (!Number.isFinite(size) || size >= 1e15) return value
  const result = digits < 0 ? how(size) * scale : how(size) / scale
  return value < 0 ? -result : result
}

function modulo(value: number, divisor: number): Scalar {
  if (divisor === 0) return FormulaError.DIV
  // Past some size of the quotient Excel gives up.
  if (Math.abs(value / divisor) > 1e12) throw UNSURE
  const rest = value % divisor
  return rest !== 0 && rest < 0 !== divisor < 0 ? rest + divisor : rest
}

function toMultiple(value: number, step: number, how: (steps: number) => number): Scalar {
  if (value > 0 && step < 0) return FormulaError.NUM
  return finite(how(digits15(value / step)) * step)
}

/// Excel keeps the parts of a date or time in 16 bits.
const LARGEST_PART = 32_767

/** Whole seconds, as Excel takes a date and time apart. */
const secondsOf = (serial: number): number => Math.round(serial * 86_400)

const withDay =
  (use: (day: number, ...more: number[]) => Scalar) =>
  (serial: number, ...more: number[]): Scalar =>
    serial < 0 || serial >= LAST_DAY + 1
      ? FormulaError.NUM
      : use(Math.floor(secondsOf(serial) / 86_400), ...more)

const ofDay =
  (use: (day: number, ...more: number[]) => Scalar, most = 1): Built =>
  (c, args) => {
    if (c.view.date1904) throw new Unsupported('1904 dates')
    count(args, 1, most)
    return c.numbers(args, withDay(use))
  }

const ofTime = (use: (seconds: number) => number): Built =>
  numeric(
    (serial) =>
      serial < 0 || serial >= LAST_DAY + 1 ? FormulaError.NUM : use(secondsOf(serial) % 86_400),
    1,
  )

function weekday(day: number, type = 1): Scalar {
  const fromSunday = (day + 6) % 7
  if (type === 1) return fromSunday + 1
  if (type === 2) return ((fromSunday + 6) % 7) + 1
  if (type === 3) return (fromSunday + 6) % 7
  if (type >= 11 && type <= 17) return ((fromSunday - (Math.trunc(type) - 10) + 7) % 7) + 1
  return FormulaError.NUM
}

/** The day `months` months on; `end`: the last of that month. */
function monthsOn(day: number, months: number, end: boolean): Scalar {
  const { year, month, day: of } = datePartsOf(day)
  const target = month + Math.trunc(months)
  // Work back from the next month in serial days so February 1900 includes day 60.
  const last = daySerial(year, target + 1, 1) - 1
  const serial = end ? last : Math.min(daySerial(year, target, 1) + of - 1, last)
  // A month outside the host calendar can produce NaN.
  return serial >= 0 && serial <= LAST_DAY ? serial : FormulaError.NUM
}

const inMonths =
  (end: boolean): Built =>
  (c, args) => {
    if (c.view.date1904) throw new Unsupported('1904 dates')
    count(args, 2)
    return c.addInNumbers(
      args,
      withDay((day, months) => monthsOn(day, months!, end)),
    )
  }

/** Whole months from one day to another. */
function monthsBetween(from: number, to: number): number {
  const [start, end] = [datePartsOf(from), datePartsOf(to)]
  const months = (end.year - start.year) * 12 + end.month - start.month
  return end.day < start.day ? months - 1 : months
}

const datedif: Built = (c, args) => {
  if (c.view.date1904) throw new Unsupported('1904 dates')
  count(args, 3)
  const unit = String(constant(args[2])).toUpperCase()
  if (!['D', 'M', 'Y', 'YM'].includes(unit)) throw new Unsupported('unit')
  return c.numbers(args.slice(0, 2), (start, end) => {
    const [from, to] = [Math.floor(start!), Math.floor(end!)]
    if (from < 0 || to < from || to > LAST_DAY) return FormulaError.NUM
    if (unit === 'D') return to - from
    const months = monthsBetween(from, to)
    return unit === 'M' ? months : unit === 'Y' ? Math.floor(months / 12) : months % 12
  })
}

const lookupValue = (value: Scalar): Exclude<Scalar, null> => value ?? 0

/** How a lookup takes texts: `*` and `?` stand for others, or it is as loose as XLOOKUP. */
type Lookup = 'wildcards' | 'loosely'

/** Which row of the area holds the value; -1: none. */
function exactRow(area: Area, column: number, value: Scalar, how: Lookup): number {
  const wanted = lookupValue(value)
  if (isError(wanted)) throw UNSURE
  if (how === 'wildcards' && typeof wanted === 'string' && hasWildcard(wanted)) {
    const pattern = wildcardPattern(wanted)
    for (let row = area.first; row <= area.last; row += 1) {
      const cell = area.read(row, column)
      if (typeof cell === 'string' && pattern.test(cell)) return row
    }
    return -1
  }
  return area.firstRowOf(column, wanted, how === 'loosely')
}

function nearestRow(area: Area, column: number, value: Scalar): number {
  const wanted = lookupValue(value)
  if (isError(wanted) || typeof wanted === 'boolean') throw UNSURE
  return area.nearestRow(column, wanted)
}

/** Whether a lookup takes the nearest value below; that is what leaving it out means. */
function approximate(c: Compiler, arg: Argument | undefined): Evaluate {
  return arg === undefined ? () => true : c.value(arg)
}

const vlookup: Built = (c, args) => {
  count(args, 3, 4)
  c.whole()
  const value = c.value(args[0]!)
  const table = c.range(args[1]!)
  const index = c.value(args[2]!)
  const nearest = approximate(c, args[3])
  return (row) => {
    const wanted = value(row)
    const position = toNumber(index(row))
    const near = toBoolean(nearest(row))
    const error = errorIn(wanted, position, near)
    if (error) return error
    const column = Math.trunc(position as number)
    if (column < 1) return FormulaError.VALUE
    if (column > table.width) return FormulaError.REF
    table.at(row)
    const found = near
      ? nearestRow(table, table.left, wanted)
      : exactRow(table, table.left, wanted, 'wildcards')
    return found < 0 ? FormulaError.NA : table.read(found, table.left + column - 1)
  }
}

/** The position (from 0) of a value in a range one cell wide or high; -1: none. */
function positionIn(area: Area, value: Scalar, how: Lookup): number {
  if (area.width === 1) {
    const row = exactRow(area, area.left, value, how)
    return row < 0 ? -1 : row - area.first
  }
  const wanted = lookupValue(value)
  if (isError(wanted)) throw UNSURE
  const pattern =
    how === 'wildcards' && typeof wanted === 'string' && hasWildcard(wanted)
      ? wildcardPattern(wanted)
      : null
  const keyOf = (text: string): string =>
    how === 'loosely' ? comparableInAnyWidth(text) : text.toLowerCase()
  for (let column = area.left; column <= area.right; column += 1) {
    const cell = area.read(area.first, column)
    const matches = pattern
      ? typeof cell === 'string' && pattern.test(cell)
      : typeof cell === 'string' && typeof wanted === 'string'
        ? keyOf(cell) === keyOf(wanted)
        : cell === wanted
    if (matches) return column - area.left
  }
  return -1
}

/** Where the first empty cell of such a range is: only XLOOKUP looks for one. */
function emptyPosition(area: Area): number {
  if (area.width === 1) {
    const row = area.firstEmptyRow(area.left)
    return row < 0 ? -1 : row - area.first
  }
  for (let column = area.left; column <= area.right; column += 1) {
    if (area.read(area.first, column) === null) return column - area.left
  }
  return -1
}

const oneLine = (area: Area): Area => {
  if (area.width !== 1 && area.height !== 1) throw new Unsupported('range')
  return area
}

const match: Built = (c, args) => {
  count(args, 2, 3)
  c.whole()
  const value = c.value(args[0]!)
  const area = oneLine(c.range(args[1]!))
  const type = args.length === 2 ? 1 : Number(constant(args[2]))
  if (type !== 0 && (type !== 1 || area.width !== 1)) throw new Unsupported('match type')
  return (row) => {
    const wanted = value(row)
    if (isError(wanted)) return wanted
    area.at(row)
    const at =
      type === 0
        ? positionIn(area, wanted, 'wildcards')
        : nearestRow(area, area.left, wanted) - area.first
    return at < 0 ? FormulaError.NA : at + 1
  }
}

const index: Built = (c, args) => {
  count(args, 2, 3)
  c.whole()
  const area = c.range(args[0]!)
  const first = c.value(args[1]!)
  const second = args.length === 3 ? c.value(args[2]!) : null
  return (row) => {
    const down = toNumber(first(row))
    const across = second ? toNumber(second(row)) : 1
    if (isError(down)) return down
    if (isError(across)) return across
    let [line, column] = [Math.trunc(down), Math.trunc(across)]
    // One number counts along a range that is a single row.
    if (!second && area.height === 1) [line, column] = [1, line]
    else if (!second && area.width > 1) return FormulaError.REF
    // 0 is a whole row or column of the range.
    if (line === 0 || column === 0) throw UNSURE
    if (line < 0 || column < 0) return FormulaError.VALUE
    if (line > area.height || column > area.width) return FormulaError.REF
    return area.read(area.at(row).first + line - 1, area.left + column - 1)
  }
}

const xlookup: Built = (c, args) => {
  count(args, 3, 5)
  c.whole()
  if (args.length === 5 && constant(args[4]) !== 0) throw new Unsupported('match mode')
  const value = c.value(args[0]!)
  const area = oneLine(c.range(args[1]!))
  const results = oneLine(c.range(args[2]!))
  if (area.width !== results.width || area.height !== results.height) throw new Unsupported('shape')
  const otherwise = args[3] ? c.value(args[3]) : (): Scalar => FormulaError.NA
  return (row) => {
    const wanted = value(row)
    if (isError(wanted)) return wanted
    area.at(row)
    const at = wanted === null ? emptyPosition(area) : positionIn(area, wanted, 'loosely')
    if (at < 0) return otherwise(row)
    results.at(row)
    return area.width === 1
      ? results.read(results.first + at, results.left)
      : results.read(results.first, results.left + at)
  }
}

type Summary = 'sum' | 'count' | 'average' | 'max' | 'min'
interface Matches {
  readonly totals: Totals
  count: number
}

/** SUMIF and its kin: what the cells of `target` come to where every range meets its criterion. */
function conditional(
  c: Compiler,
  how: Summary,
  target: Area | null,
  pairs: readonly (readonly [Area, Argument])[],
  sameSize: boolean,
): Evaluate {
  const [shape] = pairs[0]!
  const areas = [...pairs.map(([area]) => area), ...(target ? [target] : [])]
  const alike = areas.every((area) => area.width === shape.width && area.growsLike(shape))
  if (!alike && areas.some(({ height }) => Number.isNaN(height))) throw new Unsupported('range')
  if (!alike && sameSize) return () => FormulaError.VALUE
  if (!alike && target && target.width !== shape.width) throw new Unsupported('range')
  const wanted = pairs.map(([, criterion]) => c.value(criterion))
  const criteria = new Map<Scalar, Criterion>()
  const results = new Map<string, Scalar>()
  const growing = new Map<MatchKey, { first: number; next: number; found: Matches }>()
  const fixed = areas.every((area) => area.fixed)
  return (row) => {
    const values = wanted.map((value) => value(row))
    const name = fixed
      ? values.map((value) => `${typeof value}${isError(value) ? value.code : value}`).join('\0')
      : ''
    const known = fixed ? results.get(name) : undefined
    if (known !== undefined) return known
    const tests = values.map((value) => {
      let criterion = criteria.get(value)
      if (!criterion) criteria.set(value, (criterion = criterionOf(value)))
      return criterion
    })
    for (const area of areas) area.at(row)
    let found: Matches = { totals: new Totals(), count: 0 }
    const include = (down: number, across: number): void => {
      for (let at = 0; at < pairs.length; at += 1) {
        const area = pairs[at]![0]
        if (!tests[at]!.test(area.read(area.first + down, area.left + across))) return
      }
      found.count += 1
      if (target) found.totals.add(target.read(target.first + down, target.left + across))
    }
    // The rows to look at: those of the rarest value asked for, or all of them.
    let fewest: { readonly rows: readonly number[]; readonly area: Area; key: MatchKey } | null =
      null
    if (shape.width === 1) {
      for (const [at, [area]] of pairs.entries()) {
        const criterion = tests[at]!
        const rows = area.rowsOf(area.left, criterion)
        if (rows && rows.length < (fewest?.rows.length ?? Infinity)) {
          fewest = { rows, area, key: criterion.key! }
        }
      }
    }
    if (fewest) {
      const { rows, area, key } = fewest
      let from = lowerBound(rows, area.first)
      // A range that only grows goes on from where the row before left it.
      const before = pairs.length === 1 ? growing.get(key) : undefined
      if (before && before.first === area.first && (rows[before.next - 1] ?? -1) <= area.last) {
        found = before.found
        from = before.next
      }
      while (from < rows.length && rows[from]! <= area.last) {
        include(rows[from]! - area.first, 0)
        from += 1
      }
      if (pairs.length === 1) growing.set(key, { first: area.first, next: from, found })
    } else {
      // Each area has its own origin. Stop only once every aligned row is empty.
      const used = Math.max(...areas.map((area) => area.sheet.lastRow - area.first + 1))
      const rows = Math.max(0, Math.min(shape.rowCount, used))
      for (let down = 0; down < rows; down += 1) {
        for (let across = 0; across < shape.width; across += 1) include(down, across)
      }
      // The empty rows below the last cell: they add nothing, but they count.
      if (tests.every(({ test }) => test(null))) {
        found.count += (shape.rowCount - rows) * shape.width
      }
    }
    const { totals } = found
    const result = ((): Scalar => {
      if (how === 'count') return found.count
      if (totals.error) return totals.error
      if (how === 'sum') return finite(totals.sum)
      if (how === 'average') {
        return totals.numbers === 0 ? FormulaError.DIV : totals.sum / totals.numbers
      }
      return totals.numbers === 0 ? 0 : totals[how]
    })()
    if (fixed) results.set(name, result)
    return result
  }
}

/** SUMIF(range, criterion, target) */
const byOne =
  (how: Summary): Built =>
  (c, args) => {
    count(args, 2, how === 'count' ? 2 : 3)
    const area = c.range(args[0]!)
    const target = args[2] ? c.range(args[2]) : area
    return conditional(c, how, how === 'count' ? null : target, [[area, args[1]!]], false)
  }

/** SUMIFS(target, range, criterion, …) */
const byMany =
  (how: Summary): Built =>
  (c, args) => {
    const rest = how === 'count' ? args : args.slice(1)
    if (rest.length < 2 || rest.length % 2 === 1) throw new Unsupported('argument count')
    const pairs = Array.from(
      { length: rest.length / 2 },
      (_unused, at) => [c.range(rest[at * 2]!), rest[at * 2 + 1]!] as const,
    )
    return conditional(c, how, how === 'count' ? null : c.range(args[0]!), pairs, true)
  }

/** AND, OR and XOR: only numbers and booleans count. */
const logical =
  (use: (yes: number, all: number) => boolean): Built =>
  (c, args) => {
    const operands = c.operands(args, true)
    return (row) => {
      let yes = 0
      let all = 0
      let failed: FormulaError | null = null
      const add = (value: Scalar): void => {
        if (isError(value)) failed ??= value
        else if (typeof value === 'number' || typeof value === 'boolean') {
          all += 1
          if (value) yes += 1
        }
      }
      for (const operand of operands) {
        if ('area' in operand) {
          const { area } = operand
          area.at(row)
          for (let line = area.first; line <= area.last; line += 1) {
            for (let column = area.left; column <= area.right; column += 1) {
              add(area.read(line, column))
            }
          }
          continue
        }
        if ('cells' in operand) {
          const cells = operand.cells(row)
          if (cells instanceof FormulaError) failed ??= cells
          else for (const [result] of cells) add(result!)
          continue
        }
        const value = operand.value(row)
        const flag = toBoolean(value)
        // A text that is no boolean counts as little as it does in a range.
        if (typeof value !== 'string' || !isError(flag)) add(flag)
      }
      return failed ?? (all === 0 ? FormulaError.VALUE : use(yes, all))
    }
  }

const ranked =
  (use: (sorted: Float64Array, value: number) => Scalar): Built =>
  (c, args) => {
    count(args, 2)
    const area = c.range(args[0]!)
    const position = c.value(args[1]!)
    return (row) => {
      const sorted = area.at(row).sortedNumbers()
      const at = toNumber(position(row))
      return isError(at) ? at : sorted instanceof FormulaError ? sorted : use(sorted, at)
    }
  }

const rank: Built = (c, args) => {
  count(args, 2, 3)
  const value = c.value(args[0]!)
  const area = c.range(args[1]!)
  const ascending = args.length === 3 ? c.value(args[2]!) : (): Scalar => 0
  return (row) => {
    const wanted = toNumber(value(row))
    const order = toBoolean(ascending(row))
    const sorted = area.at(row).sortedNumbers()
    if (isError(wanted)) return wanted
    if (isError(order)) return order
    if (sorted instanceof FormulaError) return sorted
    /** How many numbers are below the limit. */
    const below = (limit: (cell: number) => boolean): number => {
      let low = 0
      let high = sorted.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (limit(sorted[middle]!)) low = middle + 1
        else high = middle
      }
      return low
    }
    const first = below((cell) => cell < wanted)
    if (sorted[first] !== wanted) return FormulaError.NA
    return order ? first + 1 : sorted.length - below((cell) => cell <= wanted) + 1
  }
}

/** A function of all numbers of one range, in ascending order. */
const ofSorted =
  (use: (sorted: Float64Array) => Scalar): Built =>
  (c, args) => {
    count(args, 1)
    const area = c.range(args[0]!)
    return (row) => {
      const sorted = area.at(row).sortedNumbers()
      return sorted instanceof FormulaError ? sorted : use(sorted)
    }
  }

const mode: Built = (c, args) => {
  count(args, 1)
  const area = c.range(args[0]!)
  const passed = { rows: 'none', errors: false, nested: false } as const
  return (row) => ofNumbers(statistics.mode)(collect(c, [area], row, passed))
}

/** What SUBTOTAL and AGGREGATE pass over. */
interface Passed {
  readonly rows: 'none' | 'filtered' | 'hidden'
  readonly errors: boolean
  /** Cells that hold a subtotal themselves. */
  readonly nested: boolean
}
interface Collected {
  readonly totals: Totals
  readonly numbers: number[]
}

function collect(c: Compiler, areas: readonly Area[], row: number, passed: Passed): Collected {
  const all: Collected = { totals: new Totals(), numbers: [] }
  for (const area of areas) {
    area.at(row)
    const { sheet } = area
    const hidden = passed.rows === 'none' ? null : c.view.hidden(sheet.id)
    const isSubtotal = passed.nested ? c.view.isSubtotal(sheet.id) : null
    for (let line = area.first; line <= area.last; line += 1) {
      const how = hidden ? hidden(line) : 0
      if (how === 1 || (how === 2 && passed.rows === 'hidden')) continue
      for (let column = area.left; column <= area.right; column += 1) {
        const value = area.read(line, column)
        if (value === null || (passed.errors && isError(value))) continue
        if (isSubtotal?.(line, column)) continue
        all.totals.add(value)
        if (typeof value === 'number') all.numbers.push(value)
      }
    }
  }
  return all
}

/** The whole number that tells which function is meant, or what is passed over. */
function functionNumber(arg: Argument | undefined): number {
  const value = constant(arg)
  if (value !== null && typeof value !== 'number') throw new Unsupported('function number')
  return Math.trunc(value ?? 0)
}

const subtotal: Built = (c, args) => {
  if (args.length < 2) throw new Unsupported('argument count')
  c.whole()
  const code = functionNumber(args[0])
  const use = code < 12 || (code > 100 && code < 112) ? AGGREGATES[code % 100] : undefined
  if (!use) throw new Unsupported('function number')
  const areas = args.slice(1).map((arg) => c.range(arg))
  const passed = { rows: code > 100 ? 'hidden' : 'filtered', errors: false, nested: true } as const
  return (row) => use(collect(c, areas, row, passed))
}

const aggregate: Built = (c, args) => {
  if (args.length < 3) throw new Unsupported('argument count')
  c.whole()
  const code = functionNumber(args[0])
  const option = functionNumber(args[1])
  if (option < 0 || option > 7) throw new Unsupported('option')
  const passed: Passed = {
    rows: option % 2 === 1 ? 'hidden' : 'none',
    errors: option % 4 > 1,
    nested: option < 4,
  }
  const use = AGGREGATES[code]
  if (use) {
    const areas = args.slice(2).map((arg) => c.range(arg))
    return (row) => use(collect(c, areas, row, passed))
  }
  const pick = AGGREGATE_PICKS[code]
  if (!pick) throw new Unsupported('function number')
  count(args, 4)
  const position = c.value(args[3]!)
  const picked = ({ totals, numbers }: Collected, at: number): Scalar =>
    totals.error ?? pick(Float64Array.from(numbers).sort(), at)
  const area = c.area(args[2]!)
  if (area) {
    return (row) => {
      const at = toNumber(position(row))
      return isError(at) ? at : picked(collect(c, [area], row, passed), at)
    }
  }
  // Of what a calculation gives for each cell of a range, no row counts as hidden.
  let at = 0
  const evaluate = c.overCells([args[2]!], (cells, count) => {
    const all: Collected = { totals: new Totals(), numbers: [] }
    let last: Scalar = null
    for (const [value] of cells()) {
      last = value!
      if (passed.errors && count > 1 && isError(last)) continue
      all.totals.add(last)
      if (typeof last === 'number') all.numbers.push(last)
    }
    if (count === Infinity && typeof last === 'number') throw UNSURE
    return picked(all, at)
  })
  return (row) => {
    const wanted = toNumber(position(row))
    if (isError(wanted)) return wanted
    at = wanted
    return evaluate(row)
  }
}

const sum = (totals: Totals): Scalar =>
  totals.error ?? finite(settled(totals.sum, totals.lastNumber))
const average = (totals: Totals): Scalar =>
  totals.error ??
  (totals.numbers === 0
    ? FormulaError.DIV
    : finite(settled(totals.sum, totals.lastNumber) / totals.numbers))
const largest = (totals: Totals): Scalar => totals.error ?? (totals.numbers === 0 ? 0 : totals.max)
const smallest = (totals: Totals): Scalar => totals.error ?? (totals.numbers === 0 ? 0 : totals.min)

const ofNumbers =
  (use: (numbers: number[]) => Scalar) =>
  ({ totals, numbers }: Collected): Scalar =>
    totals.error ?? use(numbers)

/** By the number SUBTOTAL and AGGREGATE know them by; SUBTOTAL has the first 11. */
const AGGREGATES: Partial<Record<number, (all: Collected) => Scalar>> = {
  1: ({ totals }) => average(totals),
  2: ({ totals }) => totals.numbers,
  3: ({ totals }) => totals.filled,
  4: ({ totals }) => largest(totals),
  5: ({ totals }) => smallest(totals),
  6: ofNumbers(statistics.product),
  7: ofNumbers((numbers) => statistics.deviation(numbers, 1)),
  8: ofNumbers((numbers) => statistics.deviation(numbers, 0)),
  9: ({ totals }) => sum(totals),
  10: ofNumbers((numbers) => statistics.variance(numbers, 1)),
  11: ofNumbers((numbers) => statistics.variance(numbers, 0)),
  12: ofNumbers((numbers) => statistics.median(Float64Array.from(numbers).sort())),
  13: ofNumbers(statistics.mode),
}
/** These take the place asked for besides. */
const AGGREGATE_PICKS: Partial<Record<number, (sorted: Float64Array, at: number) => Scalar>> = {
  14: statistics.largest,
  15: statistics.smallest,
  16: statistics.percentile,
  17: statistics.quartile,
  18: statistics.percentileWithin,
  19: statistics.quartileWithin,
}

const totalled =
  (use: (totals: Totals) => Scalar, value?: (totals: Totals, value: Scalar) => void): Built =>
  (c, args) =>
    c.totals(args, use, value)

const branch =
  (otherwise: (value: Scalar) => boolean): Built =>
  (c, args) => {
    count(args, 2)
    c.whole()
    const value = c.value(args[0]!)
    const instead = c.value(args[1]!)
    return (row) => {
      const result = value(row)
      return otherwise(result) ? instead(row) : result
    }
  }

const slice =
  (use: (text: string, length: number) => string): Built =>
  (c, args) => {
    count(args, 1, 2)
    const text = c.value(args[0]!)
    const length = args.length === 2 ? c.value(args[1]!) : (): Scalar => 1
    return (row) => {
      const from = toText(text(row))
      const size = toNumber(length(row))
      if (isError(from)) return from
      if (isError(size)) return size
      return size < 0 ? FormulaError.VALUE : use(from, Math.trunc(size))
    }
  }

const find =
  (search: (within: string, wanted: string, from: number) => number): Built =>
  (c, args) => {
    count(args, 2, 3)
    const values = args.map((arg) => c.value(arg))
    return (row) => {
      const wanted = toText(values[0]!(row))
      const within = toText(values[1]!(row))
      const start = values[2] ? toNumber(values[2](row)) : 1
      if (isError(wanted)) return wanted
      if (isError(within)) return within
      if (isError(start)) return start
      const from = Math.trunc(start) - 1
      if (from < 0 || from > within.length) return FormulaError.VALUE
      const at = search(within, wanted, from)
      return at < 0 ? FormulaError.VALUE : at + 1
    }
  }

const join = (c: Compiler, args: readonly Argument[], separator = '', skip = false): Evaluate => {
  const operands = c.operands(args)
  return (row) => {
    const parts: string[] = []
    let failed: FormulaError | null = null
    const add = (value: Scalar): void => {
      const text = toText(value)
      if (isError(text)) failed ??= text
      else if (text !== '' || !skip) parts.push(text)
    }
    for (const operand of operands) {
      if ('value' in operand) add(operand.value(row))
      else {
        const { area } = operand
        area.at(row)
        for (let line = area.first; line <= area.last; line += 1) {
          for (let column = area.left; column <= area.right; column += 1)
            add(area.read(line, column))
        }
      }
    }
    return failed ?? joined(parts.join(separator))
  }
}

/// Digits, separators and the parts of dates and times that read the same on
/// every computer; not the names of months and days.
const TEXT_FORMAT =
  /^(?:[#0?.,% ;()\-+/:]|[yY]{2}|[yY]{4}|[mM]{1,2}|[dD]{1,2}|[hH]{1,2}|[sS]{1,2}|"[^"]*"|[가-힣])+$/

/** A number at the decimals its format shows, rounded the way ROUND does. */
function roundedFor(pattern: string, value: number): number {
  if (/[ymdhs;]/i.test(pattern)) return value
  const decimals = /\.([#0?]+)/.exec(pattern)?.[1]?.length ?? 0
  const percents = pattern.replace(/"[^"]*"/g, '').split('%').length - 1
  return rounded(value, decimals + percents * 2, (size) => Math.floor(size + 0.5)) as number
}

/** Letters whose capital is longer (ß) stay as they are. */
const upper = (text: string): string =>
  [...text]
    .map((letter) => {
      const capital = letter.toUpperCase()
      return capital.length === letter.length ? capital : letter
    })
    .join('')

const FUNCTIONS: Record<string, Built> = {
  // Totals
  SUM: totalled(sum),
  AVERAGE: totalled(average),
  MAX: totalled(largest),
  MIN: totalled(smallest),
  COUNT: totalled(
    (totals) => totals.numbers,
    (totals, value) => {
      const number = typeof value === 'string' ? textNumber(value) : value
      if (typeof number === 'number' || typeof number === 'boolean') totals.numbers += 1
    },
  ),
  COUNTA: totalled(
    (totals) => totals.filled,
    (totals) => void (totals.filled += 1),
  ),
  COUNTBLANK: (c, args) => {
    count(args, 1)
    const area = c.range(args[0]!)
    return (row) => {
      const { filled, blankTexts } = area.at(row).totals()
      return area.rowCount * area.width - filled + blankTexts
    }
  },
  SUMIF: byOne('sum'),
  COUNTIF: byOne('count'),
  AVERAGEIF: byOne('average'),
  SUMIFS: byMany('sum'),
  COUNTIFS: byMany('count'),
  AVERAGEIFS: byMany('average'),
  MAXIFS: byMany('max'),
  MINIFS: byMany('min'),
  SUBTOTAL: subtotal,
  AGGREGATE: aggregate,
  SUMPRODUCT: (c, args) => {
    if (args.length === 0 || args.includes(null)) throw new Unsupported('arguments')
    return c.overCells(args as FormulaNode[], (cells, count) => {
      let total = 0
      let last = 0
      for (const factors of cells()) {
        const error = errorIn(...factors)
        if (error) return error
        // Only numbers count here: a text or a boolean is 0.
        last = factors.reduce<number>(
          (product, factor) => (typeof factor === 'number' ? product * factor : 0),
          1,
        )
        total += last
      }
      if (count === Infinity && last !== 0) throw UNSURE
      return finite(total)
    })
  },
  PRODUCT: (c, args) => {
    const operands = c.operands(args)
    return (row) => {
      let product: number | null = null
      let failed: FormulaError | null = null
      const add = (value: Scalar): void => {
        if (isError(value)) failed ??= value
        else if (typeof value === 'number') product = (product ?? 1) * value
      }
      for (const operand of operands) {
        if ('value' in operand) {
          add(toNumber(operand.value(row)))
          continue
        }
        const { area } = operand
        area.at(row)
        for (let line = area.first; line <= area.last; line += 1) {
          for (let column = area.left; column <= area.right; column += 1)
            add(area.read(line, column))
        }
      }
      return failed ?? finite(product ?? 0)
    }
  },
  LARGE: ranked(statistics.largest),
  SMALL: ranked(statistics.smallest),
  PERCENTILE: ranked(statistics.percentile),
  'PERCENTILE.INC': ranked(statistics.percentile),
  'PERCENTILE.EXC': ranked(statistics.percentileWithin),
  QUARTILE: ranked(statistics.quartile),
  'QUARTILE.INC': ranked(statistics.quartile),
  'QUARTILE.EXC': ranked(statistics.quartileWithin),
  MEDIAN: ofSorted(statistics.median),
  MODE: mode,
  'MODE.SNGL': mode,
  RANK: rank,
  'RANK.EQ': rank,
  STDEV: ofSorted((sorted) => statistics.deviation(sorted, 1)),
  'STDEV.S': ofSorted((sorted) => statistics.deviation(sorted, 1)),
  STDEVP: ofSorted((sorted) => statistics.deviation(sorted, 0)),
  'STDEV.P': ofSorted((sorted) => statistics.deviation(sorted, 0)),
  VAR: ofSorted((sorted) => statistics.variance(sorted, 1)),
  'VAR.S': ofSorted((sorted) => statistics.variance(sorted, 1)),
  VARP: ofSorted((sorted) => statistics.variance(sorted, 0)),
  'VAR.P': ofSorted((sorted) => statistics.variance(sorted, 0)),

  // Numbers
  ABS: numeric(Math.abs, 1),
  SIGN: numeric(Math.sign, 1),
  SQRT: numeric((value) => (value < 0 ? FormulaError.NUM : Math.sqrt(value)), 1),
  POWER: numeric(power, 2),
  EXP: numeric((value) => finite(Math.exp(value)), 1),
  LN: numeric((value) => (value <= 0 ? FormulaError.NUM : Math.log(value)), 1),
  LOG: numeric(
    (value, base = 10) => {
      if (value <= 0 || base <= 0) return FormulaError.NUM
      if (base === 1) return FormulaError.DIV
      return base === 10 ? Math.log10(value) : digits15(Math.log(value) / Math.log(base))
    },
    1,
    2,
  ),
  LOG10: numeric((value) => (value <= 0 ? FormulaError.NUM : Math.log10(value)), 1),
  PI: numeric(() => Math.PI, 0),
  INT: numeric((value) => Math.floor(digits15(value)), 1),
  ROUND: numeric((value, places) => rounded(value, places!, (size) => Math.floor(size + 0.5)), 2),
  ROUNDUP: numeric((value, places) => rounded(value, places!, Math.ceil), 2),
  ROUNDDOWN: numeric((value, places) => rounded(value, places!, Math.floor), 2),
  TRUNC: numeric((value, places = 0) => rounded(value, places, Math.floor), 1, 2),
  MOD: numeric((value, divisor) => modulo(value, divisor!), 2),
  QUOTIENT: addIn(
    (value, by) => (by === 0 ? FormulaError.DIV : finite(Math.trunc(digits15(value / by!)))),
    2,
  ),
  CEILING: numeric((value, step) => (step === 0 ? 0 : toMultiple(value, step!, Math.ceil)), 2),
  FLOOR: numeric(
    (value, step) => (step === 0 ? FormulaError.DIV : toMultiple(value, step!, Math.floor)),
    2,
  ),
  ISEVEN: addIn((value) => Math.trunc(value) % 2 === 0, 1),
  ISODD: addIn((value) => Math.trunc(value) % 2 !== 0, 1),

  // Choices
  IF: (c, args) => {
    count(args, 2, 3)
    c.whole()
    const condition = c.value(args[0]!)
    const yes = c.value(args[1]!)
    const no = args.length === 3 ? c.value(args[2]!) : (): Scalar => false
    return (row) => {
      const holds = toBoolean(condition(row))
      return isError(holds) ? holds : holds ? yes(row) : no(row)
    }
  },
  IFS: (c, args) => {
    if (args.length === 0 || args.length % 2 === 1) throw new Unsupported('argument count')
    c.whole()
    const values = args.map((arg) => c.value(arg))
    return (row) => {
      for (let at = 0; at < values.length; at += 2) {
        const holds = toBoolean(values[at]!(row))
        if (isError(holds)) return holds
        if (holds) return values[at + 1]!(row)
      }
      return FormulaError.NA
    }
  },
  SWITCH: (c, args) => {
    if (args.length < 3) throw new Unsupported('argument count')
    c.whole()
    const [value, ...rest] = args.map((arg) => c.value(arg))
    return (row) => {
      const wanted = value!(row)
      if (isError(wanted)) return wanted
      for (let at = 0; at + 1 < rest.length; at += 2) {
        const candidate = rest[at]!(row)
        if (isError(candidate)) return candidate
        if (compareScalars(wanted, candidate) === 0) return rest[at + 1]!(row)
      }
      return rest.length % 2 === 1 ? rest.at(-1)!(row) : FormulaError.NA
    }
  },
  CHOOSE: (c, args) => {
    if (args.length < 2) throw new Unsupported('argument count')
    c.whole()
    const [position, ...choices] = args.map((arg) => c.value(arg))
    return (row) => {
      const at = toNumber(position!(row))
      if (isError(at)) return at
      const choice = choices[Math.trunc(at) - 1]
      return choice ? choice(row) : FormulaError.VALUE
    }
  },
  IFERROR: branch(isError),
  IFNA: branch((value) => value === FormulaError.NA),
  AND: logical((yes, all) => yes === all),
  OR: logical((yes) => yes > 0),
  XOR: logical((yes) => yes % 2 === 1),
  NOT: (c, args) => {
    count(args, 1)
    const value = c.value(args[0]!)
    return (row) => {
      const flag = toBoolean(value(row))
      return isError(flag) ? flag : !flag
    }
  },
  TRUE: (_c, args) => (count(args, 0), () => true),
  FALSE: (_c, args) => (count(args, 0), () => false),
  NA: (_c, args) => (count(args, 0), () => FormulaError.NA),
  ISBLANK: test((value) => value === null),
  ISNUMBER: test((value) => typeof value === 'number'),
  ISTEXT: test((value) => typeof value === 'string'),
  ISNONTEXT: test((value) => typeof value !== 'string'),
  ISLOGICAL: test((value) => typeof value === 'boolean'),
  ISERROR: test(isError),
  ISERR: test((value) => isError(value) && value !== FormulaError.NA),
  ISNA: test((value) => value === FormulaError.NA),

  // Lookups
  VLOOKUP: vlookup,
  MATCH: match,
  INDEX: index,
  XLOOKUP: xlookup,
  ROW: (c, args) => {
    count(args, 0, 1)
    if (args.length === 0) return (row) => row + 1
    const area = c.range(args[0]!)
    if (area.width !== 1) throw new Unsupported('range')
    const place = c.placeIn(area)
    return (row) => place(row)[0] + 1
  },
  COLUMN: (c, args) => {
    count(args, 0, 1)
    if (args.length === 0) return () => c.host.column + 1
    const area = c.range(args[0]!)
    if (area.height !== 1) throw new Unsupported('range')
    const place = c.placeIn(area)
    return (row) => place(row)[1] + 1
  },
  ROWS: (c, args) => {
    count(args, 1)
    const area = c.range(args[0]!)
    return (row) => area.at(row).rowCount
  },
  COLUMNS: (c, args) => {
    count(args, 1)
    const { width, height } = c.range(args[0]!)
    if (!Number.isFinite(height)) throw new Unsupported('range')
    return () => width
  },

  // Texts
  LEN: textual((text) => text.length),
  TRIM: textual((text) => text.replace(/^ +| +$/g, '').replace(/ {2,}/g, ' ')),
  UPPER: textual(upper),
  LOWER: textual((text) => text.toLowerCase()),
  VALUE: (c, args) => {
    count(args, 1)
    const value = c.value(args[0]!)
    return (row) => {
      const from = value(row)
      return typeof from === 'boolean' ? FormulaError.VALUE : toNumber(from)
    }
  },
  LEFT: slice((text, size) => text.slice(0, size)),
  RIGHT: slice((text, size) => (size === 0 ? '' : text.slice(-size))),
  MID: (c, args) => {
    count(args, 3)
    const values = args.map((arg) => c.value(arg))
    return (row) => {
      const text = toText(values[0]!(row))
      const start = toNumber(values[1]!(row))
      const size = toNumber(values[2]!(row))
      const error = errorIn(text, start, size)
      if (error) return error
      const [first, length] = [Math.trunc(start as number) - 1, Math.trunc(size as number)]
      if (first < 0 || length < 0) return FormulaError.VALUE
      return (text as string).slice(first, first + length)
    }
  },
  FIND: find((within, wanted, from) => within.indexOf(wanted, from)),
  SEARCH: find((within, wanted, from) => {
    if (!hasWildcard(wanted)) {
      const folded = within.toLowerCase()
      const needle = wanted.toLowerCase()
      // Lowercasing a Greek sigma depends on whether it ends a word.
      // Use the Unicode case-insensitive path for either spelling.
      if (
        folded.length === within.length &&
        needle.length === wanted.length &&
        !/[σς]/.test(needle)
      )
        return folded.indexOf(needle, from)
      // Case folding can expand a character. Match against the original offsets.
      const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const literal = new RegExp(escaped, 'iu')
      const at = within.slice(from).search(literal)
      return at < 0 ? -1 : at + from
    }
    const at = within.slice(from).search(wildcardPattern(wanted, true))
    return at < 0 ? -1 : at + from
  }),
  SUBSTITUTE: (c, args) => {
    count(args, 3, 4)
    const values = args.map((arg) => c.value(arg))
    return (row) => {
      const [text, from, to] = values.slice(0, 3).map((value) => toText(value(row)))
      const which = values[3] ? toNumber(values[3](row)) : null
      const error = errorIn(text!, from!, to!, which)
      if (error) return error
      const [whole, wanted, other] = [text, from, to] as [string, string, string]
      if (which !== null && (which as number) < 1) return FormulaError.VALUE
      if (wanted === '') return whole
      if (which === null) return joined(whole.replaceAll(wanted, () => other))
      const pieces = whole.split(wanted)
      const at = Math.trunc(which as number)
      if (at >= pieces.length) return whole
      const [before, after] = [pieces.slice(0, at), pieces.slice(at)]
      return joined(before.join(wanted) + other + after.join(wanted))
    }
  },
  REPLACE: (c, args) => {
    count(args, 4)
    const values = args.map((arg) => c.value(arg))
    return (row) => {
      const text = toText(values[0]!(row))
      const start = toNumber(values[1]!(row))
      const size = toNumber(values[2]!(row))
      const other = toText(values[3]!(row))
      const error = errorIn(text, start, size, other)
      if (error) return error
      const [first, length] = [Math.trunc(start as number) - 1, Math.trunc(size as number)]
      if (first < 0 || length < 0) return FormulaError.VALUE
      return joined(
        (text as string).slice(0, first) + String(other) + (text as string).slice(first + length),
      )
    }
  },
  REPT: (c, args) => {
    count(args, 2)
    const text = c.value(args[0]!)
    const times = c.value(args[1]!)
    return (row) => {
      const from = toText(text(row))
      const size = toNumber(times(row))
      if (isError(from)) return from
      if (isError(size)) return size
      if (size < 0 || from.length * Math.trunc(size) > MAX_TEXT) return FormulaError.VALUE
      return from.repeat(Math.trunc(size))
    }
  },
  EXACT: (c, args) => {
    count(args, 2)
    const [left, right] = args.map((arg) => c.value(arg))
    return (row) => {
      const a = toText(left!(row))
      const b = toText(right!(row))
      return errorIn(a, b) ?? a === b
    }
  },
  CONCATENATE: (c, args) => {
    // Its ranges are single cells; CONCAT takes whole ones.
    if (args.some((arg) => c.area(arg)?.isCell === false)) throw new Unsupported('range')
    return join(c, args)
  },
  CONCAT: (c, args) => (c.whole(), join(c, args)),
  TEXTJOIN: (c, args) => {
    if (args.length < 3) throw new Unsupported('argument count')
    c.whole()
    const separator = constant(args[0])
    const skip = constant(args[1])
    if (typeof separator !== 'string' || typeof skip !== 'boolean')
      throw new Unsupported('constant')
    return join(c, args.slice(2), separator, skip)
  },
  TEXT: (c, args) => {
    count(args, 2)
    if (c.view.date1904) throw new Unsupported('1904 dates')
    const value = c.value(args[0]!)
    const format = c.value(args[1]!)
    return (row) => {
      const from = value(row)
      const pattern = toText(format(row))
      if (isError(from)) return from
      if (isError(pattern)) return pattern
      if (typeof from === 'boolean') return toText(from)
      const number = typeof from === 'string' ? textNumber(from) : (from ?? 0)
      if (number === null) return from
      // Names of days and months, locale and color codes: as the computer has them.
      if (!TEXT_FORMAT.test(pattern)) throw UNSURE
      return numfmt.format(pattern, roundedFor(pattern, number), { throws: true }) as string
    }
  },
  N: (c, args) => {
    count(args, 1)
    const value = c.first(args[0]!)
    return (row) => {
      const from = value(row)
      return isError(from) || typeof from === 'number' ? from : from === true ? 1 : 0
    }
  },
  T: (c, args) => {
    count(args, 1)
    const value = c.first(args[0]!)
    return (row) => {
      const from = value(row)
      return isError(from) || typeof from === 'string' ? from : ''
    }
  },

  // Dates
  TODAY: (c, args) => (count(args, 0), () => Math.floor(c.view.now())),
  NOW: (c, args) => (count(args, 0), () => c.view.now()),
  DATE: (c, args) => {
    if (c.view.date1904) throw new Unsupported('1904 dates')
    count(args, 3)
    return c.numbers(args, (year, month, day) => {
      const [y, m] = [Math.floor(year!), Math.floor(month!)]
      if (y < 0 || y > 9999 || Math.abs(m) >= LARGEST_PART) return FormulaError.NUM
      const past = day! < -LARGEST_PART - 1 || day! > LARGEST_PART
      const serial = daySerial(y < 1900 ? y + 1900 : y, m, past ? LARGEST_PART : Math.floor(day!))
      return serial < 0 || serial > LAST_DAY ? FormulaError.NUM : serial
    })
  },
  YEAR: ofDay((day) => datePartsOf(day).year),
  MONTH: ofDay((day) => datePartsOf(day).month),
  DAY: ofDay((day) => datePartsOf(day).day),
  WEEKDAY: ofDay(weekday, 2),
  DATEDIF: datedif,
  EDATE: inMonths(false),
  EOMONTH: inMonths(true),
  TIME: numeric((...parts) => {
    const [hours, minutes, seconds] = parts.map(Math.floor) as [number, number, number]
    if (Math.max(hours, minutes, seconds) > LARGEST_PART) return FormulaError.NUM
    const total = hours * 3600 + minutes * 60 + seconds
    return total < 0 ? FormulaError.NUM : (total % 86_400) / 86_400
  }, 3),
  HOUR: ofTime((seconds) => Math.floor(seconds / 3600)),
  MINUTE: ofTime((seconds) => Math.floor(seconds / 60) % 60),
  SECOND: ofTime((seconds) => seconds % 60),
}

/**
 * The formula as a function of the row, for the rows it was filled into; null
 * when it is not one this app calculates. `spills`: it was typed here, so what
 * has more than one result fills cells of its own, which only the engine does.
 */
export function compileFormula(
  node: FormulaNode,
  host: Host,
  view: WorkbookView,
  findings: Findings,
  spills = false,
): Evaluate | null {
  try {
    return new Compiler(host, view, findings, spills).formula(node)
  } catch (error) {
    if (error instanceof Unsupported) return null
    throw error
  }
}

export type { SheetView }
